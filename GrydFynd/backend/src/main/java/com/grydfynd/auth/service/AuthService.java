package com.grydfynd.auth.service;

import com.grydfynd.auth.dto.*;
import com.grydfynd.auth.entity.User;
import com.grydfynd.auth.enums.AccountStatus;
import com.grydfynd.auth.enums.RoleType;
import com.grydfynd.auth.repository.UserRepository;
import com.grydfynd.auth.security.JwtService;
import com.grydfynd.common.exception.DuplicateResourceException;
import com.grydfynd.common.exception.ResourceNotFoundException;
import com.grydfynd.tenant.dto.TenantMembershipDto;
import com.grydfynd.tenant.repository.TenantMembershipRepository;
import jakarta.annotation.PostConstruct;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.DisabledException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
public class AuthService {

    private final UserRepository userRepository;
    private final TenantMembershipRepository tenantMembershipRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final RefreshTokenService refreshTokenService;
    private final Environment environment;

    @Value("${grydfynd.security.cookie.secure:false}")
    private boolean cookieSecure;

    @Value("${grydfynd.security.cookie.same-site:Lax}")
    private String cookieSameSite;

    public AuthService(UserRepository userRepository,
                       TenantMembershipRepository tenantMembershipRepository,
                       PasswordEncoder passwordEncoder,
                       JwtService jwtService,
                       RefreshTokenService refreshTokenService,
                       Environment environment) {
        this.userRepository = userRepository;
        this.tenantMembershipRepository = tenantMembershipRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.refreshTokenService = refreshTokenService;
        this.environment = environment;
    }

    @PostConstruct
    public void validateCookieConfiguration() {
        String normalized = cookieSameSite != null ? cookieSameSite.trim() : "Lax";
        if (!normalized.equalsIgnoreCase("Lax")
                && !normalized.equalsIgnoreCase("Strict")
                && !normalized.equalsIgnoreCase("None")) {
            throw new IllegalStateException("COOKIE_SAME_SITE must be one of Lax, Strict, or None.");
        }
        boolean prodProfile = Arrays.stream(environment.getActiveProfiles())
                .anyMatch(p -> p.equalsIgnoreCase("prod") || p.equalsIgnoreCase("production"));
        if ("None".equalsIgnoreCase(normalized) && !cookieSecure) {
            throw new IllegalStateException("COOKIE_SAME_SITE=None requires COOKIE_SECURE=true.");
        }
        if (prodProfile && !cookieSecure) {
            throw new IllegalStateException("COOKIE_SECURE must be true when production profile is active.");
        }
    }

    @Transactional
    public UserSummaryResponse register(RegisterRequest request) {
        String normalizedEmail = request.getEmail().trim().toLowerCase();

        if (userRepository.existsByEmailActive(normalizedEmail)) {
            throw new DuplicateResourceException("An account with this email already exists");
        }

        String passwordHash = passwordEncoder.encode(request.getPassword());
        User user = new User(normalizedEmail, request.getFullName().trim(), passwordHash);
        user.getGlobalRoles().add(RoleType.CUSTOMER);

        User savedUser = userRepository.save(user);
        return mapToUserSummary(savedUser);
    }

    @Transactional
    public AuthResponse login(LoginRequest request, HttpServletResponse response) {
        String normalizedEmail = request.getEmail().trim().toLowerCase();
        User user = userRepository.findByEmailActive(normalizedEmail)
                .orElseThrow(() -> new BadCredentialsException("Invalid email or password"));

        if (!passwordEncoder.matches(request.getPassword(), user.getPasswordHash())) {
            throw new BadCredentialsException("Invalid email or password");
        }

        if (user.getAccountStatus() != AccountStatus.ACTIVE) {
            throw new DisabledException("Account is suspended or deactivated. Please contact support.");
        }

        String accessToken = jwtService.generateAccessToken(user);
        String rawRefreshToken = refreshTokenService.createSession(user);

        setRefreshTokenCookie(response, rawRefreshToken, 7 * 24 * 60 * 60);

        return new AuthResponse(accessToken, mapToUserSummary(user));
    }

    @Transactional
    public AuthResponse refresh(String rawRefreshToken, HttpServletResponse response) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            throw new BadCredentialsException("Refresh token is required");
        }

        RefreshTokenService.RotationResult result = refreshTokenService.rotateSession(rawRefreshToken);
        User user = result.user();

        if (user.getAccountStatus() != AccountStatus.ACTIVE || user.getDeletedAt() != null) {
            throw new DisabledException("Account is no longer active");
        }

        String newAccessToken = jwtService.generateAccessToken(user);
        setRefreshTokenCookie(response, result.newRawToken(), 7 * 24 * 60 * 60);

        return new AuthResponse(newAccessToken, mapToUserSummary(user));
    }

    @Transactional
    public void logout(String rawRefreshToken, HttpServletResponse response) {
        if (rawRefreshToken != null && !rawRefreshToken.isBlank()) {
            refreshTokenService.revokeSession(rawRefreshToken);
        }
        clearRefreshTokenCookie(response);
    }

    @Transactional(readOnly = true)
    public UserSummaryResponse getCurrentUser(UUID userId) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User not found"));
        return mapToUserSummary(user);
    }

    @Transactional
    public UserSummaryResponse updateProfile(UUID userId, UpdateProfileRequest request) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User not found"));

        if (request.getFullName() != null && !request.getFullName().isBlank()) {
            user.setFullName(request.getFullName().trim());
        }
        if (request.getPhone() != null) {
            user.setPhone(request.getPhone().trim());
        }

        User updatedUser = userRepository.save(user);
        return mapToUserSummary(updatedUser);
    }

    public UserSummaryResponse mapToUserSummary(User user) {
        List<TenantMembershipDto> memberships = tenantMembershipRepository.findAllByUserIdActive(user.getId())
                .stream()
                .map(m -> new TenantMembershipDto(
                        m.getTenant().getId(),
                        m.getTenant().getBusinessName(),
                        m.getRole(),
                        m.getMembershipStatus(),
                        m.getRole() == RoleType.VENUE_OWNER
                                || m.getRole() == RoleType.VENUE_MANAGER
                                || m.isCanCollectOfflinePayments()
                ))
                .collect(Collectors.toList());

        return new UserSummaryResponse(
                user.getId(),
                user.getEmail(),
                user.getFullName(),
                user.getPhone(),
                user.isEmailVerified(),
                user.getAccountStatus(),
                user.getGlobalRoles(),
                memberships,
                user.getCreatedAt()
        );
    }

    private void setRefreshTokenCookie(HttpServletResponse response, String token, int maxAgeSeconds) {
        Cookie cookie = new Cookie("refreshToken", token);
        cookie.setHttpOnly(true);
        cookie.setSecure(cookieSecure);
        cookie.setPath("/api/v1/auth");
        cookie.setMaxAge(maxAgeSeconds);
        cookie.setAttribute("SameSite", normalizeSameSite(cookieSameSite));
        response.addCookie(cookie);
    }

    private void clearRefreshTokenCookie(HttpServletResponse response) {
        Cookie cookie = new Cookie("refreshToken", "");
        cookie.setHttpOnly(true);
        cookie.setSecure(cookieSecure);
        cookie.setPath("/api/v1/auth");
        cookie.setMaxAge(0);
        cookie.setAttribute("SameSite", normalizeSameSite(cookieSameSite));
        response.addCookie(cookie);
    }

    private static String normalizeSameSite(String value) {
        if ("None".equalsIgnoreCase(value)) return "None";
        if ("Strict".equalsIgnoreCase(value)) return "Strict";
        return "Lax";
    }
}
