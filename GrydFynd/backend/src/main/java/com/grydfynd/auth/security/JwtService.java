package com.grydfynd.auth.security;

import com.grydfynd.auth.entity.User;
import com.grydfynd.auth.enums.RoleType;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import jakarta.annotation.PostConstruct;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.Date;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
public class JwtService {

    private static final Logger log = LoggerFactory.getLogger(JwtService.class);

    private final SecretKey key;
    private final String rawSecret;
    private final String issuer;
    private final long accessTokenValidityMinutes;
    private final Environment environment;

    public JwtService(
            @Value("${grydfynd.security.jwt.secret:}")
            String secret,
            @Value("${grydfynd.security.jwt.issuer:grydfynd}")
            String issuer,
            @Value("${grydfynd.security.jwt.access-token-validity-minutes:15}")
            long accessTokenValidityMinutes,
            Environment environment) {
        this.rawSecret = secret != null ? secret.trim() : "";
        this.issuer = issuer;
        this.accessTokenValidityMinutes = accessTokenValidityMinutes;
        this.environment = environment;
        if (this.rawSecret.getBytes(StandardCharsets.UTF_8).length < 32) {
            throw new IllegalStateException(
                    "JWT_SECRET (grydfynd.security.jwt.secret) must be configured and at least 32 bytes (256 bits).");
        }
        this.key = Keys.hmacShaKeyFor(this.rawSecret.getBytes(StandardCharsets.UTF_8));
    }

    @PostConstruct
    public void validateProductionSecret() {
        boolean prodProfile = Arrays.stream(environment.getActiveProfiles())
                .anyMatch(p -> p.equalsIgnoreCase("prod") || p.equalsIgnoreCase("production"));
        if (prodProfile) {
            String lower = rawSecret.toLowerCase();
            if (lower.contains("default-secret")
                    || lower.contains("local-dev")
                    || lower.contains("test-profile")
                    || lower.contains("change-me")
                    || lower.contains("placeholder")) {
                throw new IllegalStateException(
                        "Insecure placeholder JWT_SECRET is forbidden when production profile is active.");
            }
        }
    }

    public String generateAccessToken(User user) {
        Instant now = Instant.now();
        Instant expiry = now.plus(accessTokenValidityMinutes, ChronoUnit.MINUTES);

        List<String> roles = user.getGlobalRoles().stream()
                .map(RoleType::name)
                .collect(Collectors.toList());

        return Jwts.builder()
                .subject(user.getId().toString())
                .issuer(issuer)
                .issuedAt(Date.from(now))
                .expiration(Date.from(expiry))
                .claim("email", user.getEmail())
                .claim("roles", roles)
                .signWith(key)
                .compact();
    }

    public Claims extractClaims(String token) {
        return Jwts.parser()
                .verifyWith(key)
                .requireIssuer(issuer)
                .build()
                .parseSignedClaims(token)
                .getPayload();
    }

    public boolean validateToken(String token) {
        try {
            extractClaims(token);
            return true;
        } catch (JwtException | IllegalArgumentException e) {
            log.debug("Invalid JWT token: {}", e.getMessage());
            return false;
        }
    }

    public UUID extractUserId(String token) {
        Claims claims = extractClaims(token);
        return UUID.fromString(claims.getSubject());
    }

    public String extractEmail(String token) {
        return extractClaims(token).get("email", String.class);
    }
}
