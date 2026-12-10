package com.grydfynd.venue.service;

import com.grydfynd.auth.entity.User;
import com.grydfynd.auth.enums.MembershipStatus;
import com.grydfynd.auth.enums.RoleType;
import com.grydfynd.auth.repository.UserRepository;
import com.grydfynd.calendar.realtime.CalendarChangedEvent;
import com.grydfynd.common.exception.DuplicateResourceException;
import org.springframework.context.ApplicationEventPublisher;
import com.grydfynd.common.exception.ResourceNotFoundException;
import com.grydfynd.tenant.entity.Tenant;
import com.grydfynd.tenant.entity.TenantMembership;
import com.grydfynd.tenant.repository.TenantMembershipRepository;
import com.grydfynd.tenant.repository.TenantRepository;
import com.grydfynd.venue.dto.AmenityResponse;
import com.grydfynd.venue.dto.CreateVenueRequest;
import com.grydfynd.venue.dto.UpdateVenueRequest;
import com.grydfynd.venue.dto.VenueResponse;
import com.grydfynd.venue.entity.Amenity;
import com.grydfynd.venue.entity.OperatingHours;
import com.grydfynd.venue.entity.Venue;
import com.grydfynd.venue.enums.VenueStatus;
import com.grydfynd.venue.repository.AmenityRepository;
import com.grydfynd.venue.repository.GroundRepository;
import com.grydfynd.venue.repository.OperatingHoursRepository;
import com.grydfynd.venue.repository.VenueRepository;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.text.Normalizer;
import java.time.Instant;
import java.time.LocalTime;
import java.util.*;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Service
public class VenueService {

    private final VenueRepository venueRepository;
    private final GroundRepository groundRepository;
    private final OperatingHoursRepository operatingHoursRepository;
    private final TenantRepository tenantRepository;
    private final TenantMembershipRepository tenantMembershipRepository;
    private final UserRepository userRepository;
    private final AmenityRepository amenityRepository;
    private final VenueMediaService venueMediaService;
    private final ApplicationEventPublisher eventPublisher;

    private static final Pattern NONLATIN = Pattern.compile("[^\\w-]");
    private static final Pattern WHITESPACE = Pattern.compile("[\\s]");

    public VenueService(VenueRepository venueRepository,
                        GroundRepository groundRepository,
                        OperatingHoursRepository operatingHoursRepository,
                        TenantRepository tenantRepository,
                        TenantMembershipRepository tenantMembershipRepository,
                        UserRepository userRepository,
                        AmenityRepository amenityRepository,
                        VenueMediaService venueMediaService,
                        ApplicationEventPublisher eventPublisher) {
        this.venueRepository = venueRepository;
        this.groundRepository = groundRepository;
        this.operatingHoursRepository = operatingHoursRepository;
        this.tenantRepository = tenantRepository;
        this.tenantMembershipRepository = tenantMembershipRepository;
        this.userRepository = userRepository;
        this.amenityRepository = amenityRepository;
        this.venueMediaService = venueMediaService;
        this.eventPublisher = eventPublisher;
    }

    public void verifyTenantAccess(UUID userId, UUID tenantId, boolean requireOwnerOrManager) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User not found"));

        if (user.getGlobalRoles().contains(RoleType.PLATFORM_ADMIN)) {
            return;
        }

        Optional<TenantMembership> membership = tenantMembershipRepository
                .findByTenantIdAndUserIdAndStatus(tenantId, userId, MembershipStatus.ACTIVE);

        if (membership.isEmpty()) {
            throw new AccessDeniedException("Access denied: You do not have active membership in this facility.");
        }

        if (requireOwnerOrManager) {
            RoleType role = membership.get().getRole();
            if (role != RoleType.VENUE_OWNER && role != RoleType.VENUE_MANAGER) {
                throw new AccessDeniedException("Access denied: Only venue owners or managers can perform this operation.");
            }
        }
    }

    @Transactional
    public VenueResponse createVenue(UUID userId, UUID tenantId, CreateVenueRequest request) {
        verifyTenantAccess(userId, tenantId, true);
        validateCoordinates(request.getLatitude(), request.getLongitude());

        Tenant tenant = tenantRepository.findByIdActive(tenantId)
                .orElseThrow(() -> new ResourceNotFoundException("Tenant not found"));

        String baseSlug = toSlug(request.getName());
        String slug = generateUniqueSlug(baseSlug, null);

        Venue venue = new Venue(
                tenant,
                request.getName().trim(),
                slug,
                request.getDescription() != null ? request.getDescription().trim() : null,
                request.getAddressLine1().trim(),
                request.getAddressLine2() != null ? request.getAddressLine2().trim() : null,
                request.getCity().trim(),
                request.getState().trim(),
                request.getPostalCode().trim(),
                request.getLatitude(),
                request.getLongitude(),
                request.getContactPhone() != null ? request.getContactPhone().trim() : null,
                request.getContactEmail() != null ? request.getContactEmail().trim().toLowerCase() : null,
                request.getTimezone() != null ? request.getTimezone().trim() : "Asia/Kolkata"
        );

        if (request.getAmenityIds() != null && !request.getAmenityIds().isEmpty()) {
            List<Amenity> amenities = amenityRepository.findAllById(request.getAmenityIds());
            venue.setAmenities(new HashSet<>(amenities));
        }

        Venue saved = venueRepository.save(venue);
        venueRepository.syncLocation(saved.getId(), saved.getLongitude(), saved.getLatitude());
        ensureDefaultOperatingHours(saved);
        String coverImageUrl = venueMediaService.ensureVenueCoverImage(
                saved.getId(), saved.getName(), saved.getDescription(), List.of());
        eventPublisher.publishEvent(CalendarChangedEvent.forVenueConfig(
                saved.getTenant().getId(), saved.getId(), null));
        return mapToVenueResponse(saved, coverImageUrl);
    }

    @Transactional(readOnly = true)
    public List<VenueResponse> listVenuesByTenant(UUID userId, UUID tenantId) {
        verifyTenantAccess(userId, tenantId, false);
        List<Venue> venues = venueRepository.findAllByTenantIdActive(tenantId);
        List<UUID> venueIds = venues.stream().map(Venue::getId).collect(Collectors.toList());
        Map<UUID, String> coverUrls = venueMediaService.findCoverImageUrls(venueIds);
        return venues.stream()
                .map(v -> mapToVenueResponse(v, coverUrls.getOrDefault(
                        v.getId(), venueMediaService.resolveCoverImageUrl(v.getName(), v.getDescription(), List.of()))))
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public VenueResponse getVenue(UUID userId, UUID venueId) {
        Venue venue = venueRepository.findByIdActive(venueId)
                .orElseThrow(() -> new ResourceNotFoundException("Venue not found"));

        verifyTenantAccess(userId, venue.getTenant().getId(), false);
        return mapToVenueResponse(venue);
    }

    @Transactional
    public VenueResponse updateVenue(UUID userId, UUID venueId, UpdateVenueRequest request) {
        Venue venue = venueRepository.findByIdActive(venueId)
                .orElseThrow(() -> new ResourceNotFoundException("Venue not found"));

        verifyTenantAccess(userId, venue.getTenant().getId(), true);

        if (request.getName() != null && !request.getName().trim().isEmpty()) {
            venue.setName(request.getName().trim());
            String baseSlug = toSlug(request.getName());
            venue.setSlug(generateUniqueSlug(baseSlug, venue.getId()));
        }
        if (request.getDescription() != null) venue.setDescription(request.getDescription().trim());
        if (request.getAddressLine1() != null) venue.setAddressLine1(request.getAddressLine1().trim());
        if (request.getAddressLine2() != null) venue.setAddressLine2(request.getAddressLine2().trim());
        if (request.getCity() != null) venue.setCity(request.getCity().trim());
        if (request.getState() != null) venue.setState(request.getState().trim());
        if (request.getPostalCode() != null) venue.setPostalCode(request.getPostalCode().trim());
        if (request.getLatitude() != null || request.getLongitude() != null) {
            java.math.BigDecimal nextLat = request.getLatitude() != null ? request.getLatitude() : venue.getLatitude();
            java.math.BigDecimal nextLng = request.getLongitude() != null ? request.getLongitude() : venue.getLongitude();
            validateCoordinates(nextLat, nextLng);
            venue.setLatitude(nextLat);
            venue.setLongitude(nextLng);
        }
        if (request.getContactPhone() != null) venue.setContactPhone(request.getContactPhone().trim());
        if (request.getContactEmail() != null) venue.setContactEmail(request.getContactEmail().trim().toLowerCase());
        if (request.getTimezone() != null) venue.setTimezone(request.getTimezone().trim());

        if (request.getAmenityIds() != null) {
            List<Amenity> amenities = amenityRepository.findAllById(request.getAmenityIds());
            venue.setAmenities(new HashSet<>(amenities));
        }

        venue.setUpdatedAt(Instant.now());
        Venue saved = venueRepository.save(venue);
        venueRepository.syncLocation(saved.getId(), saved.getLongitude(), saved.getLatitude());
        List<String> sportCodes = groundRepository.findAllByVenueIdActive(saved.getId()).stream()
                .map(g -> g.getSport().getCode())
                .collect(Collectors.toList());
        venueMediaService.ensureVenueCoverImage(saved.getId(), saved.getName(), saved.getDescription(), sportCodes);
        eventPublisher.publishEvent(CalendarChangedEvent.forVenueConfig(
                saved.getTenant().getId(), saved.getId(), null));
        return mapToVenueResponse(saved);
    }

    @Transactional
    public VenueResponse updateVenueStatus(UUID userId, UUID venueId, String status) {
        Venue venue = venueRepository.findByIdActive(venueId)
                .orElseThrow(() -> new ResourceNotFoundException("Venue not found"));

        verifyTenantAccess(userId, venue.getTenant().getId(), true);

        try {
            VenueStatus newStatus = VenueStatus.valueOf(status.trim().toUpperCase());
            venue.setVenueStatus(newStatus);
            venue.setUpdatedAt(Instant.now());
            Venue saved = venueRepository.save(venue);
            eventPublisher.publishEvent(CalendarChangedEvent.forVenueConfig(
                    saved.getTenant().getId(), saved.getId(), null));
            return mapToVenueResponse(saved);
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("Invalid venue status: " + status);
        }
    }

    @Transactional
    public VenueResponse setPublished(UUID userId, UUID venueId, boolean publish) {
        Venue venue = venueRepository.findByIdActive(venueId)
                .orElseThrow(() -> new ResourceNotFoundException("Venue not found"));
        verifyTenantAccess(userId, venue.getTenant().getId(), true);
        venue.setPublished(publish);
        venue.setUpdatedAt(Instant.now());
        Venue saved = venueRepository.save(venue);
        venueRepository.syncLocation(saved.getId(), saved.getLongitude(), saved.getLatitude());
        if (publish) {
            ensureDefaultOperatingHours(saved);
            List<String> sportCodes = groundRepository.findAllByVenueIdActive(saved.getId()).stream()
                    .map(g -> g.getSport().getCode())
                    .collect(Collectors.toList());
            venueMediaService.ensureVenueCoverImage(
                    saved.getId(), saved.getName(), saved.getDescription(), sportCodes);
        }
        eventPublisher.publishEvent(CalendarChangedEvent.forVenueConfig(
                saved.getTenant().getId(), saved.getId(), null));
        return mapToVenueResponse(saved);
    }

    /**
     * Populates a standard 06:00-23:00 daily operating schedule when a new venue
     * does not yet have explicit operating hours so slots are immediately bookable.
     */
    @Transactional
    public void ensureDefaultOperatingHours(Venue venue) {
        if (!operatingHoursRepository.findAllByVenueId(venue.getId()).isEmpty()) {
            return;
        }
        List<OperatingHours> defaults = new ArrayList<>(7);
        LocalTime open = LocalTime.of(6, 0);
        LocalTime close = LocalTime.of(23, 0);
        for (short dow = 1; dow <= 7; dow++) {
            defaults.add(new OperatingHours(venue, null, dow, open, close, false));
        }
        operatingHoursRepository.saveAll(defaults);
    }

    public VenueResponse mapToVenueResponse(Venue venue) {
        String coverImageUrl = venueMediaService.findCoverImageUrl(venue.getId());
        if (coverImageUrl == null || coverImageUrl.isBlank()) {
            coverImageUrl = venueMediaService.resolveCoverImageUrl(venue.getName(), venue.getDescription(), List.of());
        }
        return mapToVenueResponse(venue, coverImageUrl);
    }

    public VenueResponse mapToVenueResponse(Venue venue, String coverImageUrl) {
        VenueResponse dto = new VenueResponse();
        dto.setId(venue.getId());
        dto.setTenantId(venue.getTenant().getId());
        dto.setTenantBusinessName(venue.getTenant().getBusinessName());
        dto.setName(venue.getName());
        dto.setSlug(venue.getSlug());
        dto.setDescription(venue.getDescription());
        dto.setAddressLine1(venue.getAddressLine1());
        dto.setAddressLine2(venue.getAddressLine2());
        dto.setCity(venue.getCity());
        dto.setState(venue.getState());
        dto.setPostalCode(venue.getPostalCode());
        dto.setLatitude(venue.getLatitude());
        dto.setLongitude(venue.getLongitude());
        dto.setContactPhone(venue.getContactPhone());
        dto.setContactEmail(venue.getContactEmail());
        dto.setTimezone(venue.getTimezone());
        dto.setVenueStatus(venue.getVenueStatus());
        dto.setCreatedAt(venue.getCreatedAt());
        dto.setUpdatedAt(venue.getUpdatedAt());

        if (venue.getAmenities() != null) {
            dto.setAmenities(venue.getAmenities().stream()
                    .map(a -> new AmenityResponse(a.getId(), a.getName(), a.getCode(), a.getIcon(), a.getSortOrder()))
                    .collect(Collectors.toList()));
        } else {
            dto.setAmenities(Collections.emptyList());
        }

        dto.setGroundCount(groundRepository.findAllByVenueIdActive(venue.getId()).size());
        dto.setPublished(venue.isPublished());
        dto.setCoverImageUrl(coverImageUrl);
        return dto;
    }

    private void validateCoordinates(java.math.BigDecimal latitude, java.math.BigDecimal longitude) {
        if (latitude == null && longitude == null) {
            return;
        }
        if (latitude == null || longitude == null) {
            throw new IllegalArgumentException("Both latitude and longitude must be provided together.");
        }
        double lat = latitude.doubleValue();
        double lng = longitude.doubleValue();
        if (lat < -90.0 || lat > 90.0) {
            throw new IllegalArgumentException("Latitude must be between -90 and 90.");
        }
        if (lng < -180.0 || lng > 180.0) {
            throw new IllegalArgumentException("Longitude must be between -180 and 180.");
        }
    }

    private String toSlug(String input) {
        String nowhitespace = WHITESPACE.matcher(input).replaceAll("-");
        String normalized = Normalizer.normalize(nowhitespace, Normalizer.Form.NFD);
        String slug = NONLATIN.matcher(normalized).replaceAll("").toLowerCase(Locale.ENGLISH);
        return slug.replaceAll("-+", "-").replaceAll("^-|-$", "");
    }

    private String generateUniqueSlug(String baseSlug, UUID currentVenueId) {
        String candidate = baseSlug.isEmpty() ? "venue" : baseSlug;
        int counter = 1;
        while (true) {
            boolean exists;
            if (currentVenueId == null) {
                exists = venueRepository.existsBySlugAndDeletedAtIsNull(candidate);
            } else {
                exists = venueRepository.existsBySlugAndIdNotAndDeletedAtIsNull(candidate, currentVenueId);
            }
            if (!exists) {
                return candidate;
            }
            counter++;
            candidate = baseSlug + "-" + counter;
        }
    }
}
