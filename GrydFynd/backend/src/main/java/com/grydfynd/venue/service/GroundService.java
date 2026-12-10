package com.grydfynd.venue.service;

import com.grydfynd.calendar.realtime.CalendarChangedEvent;
import com.grydfynd.common.exception.DuplicateResourceException;
import org.springframework.context.ApplicationEventPublisher;
import com.grydfynd.common.exception.ResourceNotFoundException;
import com.grydfynd.venue.dto.CreateGroundRequest;
import com.grydfynd.venue.dto.GroundResponse;
import com.grydfynd.venue.dto.SportResponse;
import com.grydfynd.venue.dto.UpdateGroundRequest;
import com.grydfynd.venue.entity.Ground;
import com.grydfynd.venue.entity.Sport;
import com.grydfynd.venue.entity.Venue;
import com.grydfynd.venue.enums.GroundStatus;
import com.grydfynd.venue.enums.GroundType;
import com.grydfynd.venue.enums.VenueStatus;
import com.grydfynd.venue.repository.GroundRepository;
import com.grydfynd.venue.repository.PricingRuleRepository;
import com.grydfynd.venue.repository.SportRepository;
import com.grydfynd.venue.repository.VenueRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
public class GroundService {

    private final GroundRepository groundRepository;
    private final VenueRepository venueRepository;
    private final SportRepository sportRepository;
    private final PricingRuleRepository pricingRuleRepository;
    private final VenueService venueService;
    private final VenueMediaService venueMediaService;
    private final ApplicationEventPublisher eventPublisher;

    public GroundService(GroundRepository groundRepository,
                         VenueRepository venueRepository,
                         SportRepository sportRepository,
                         PricingRuleRepository pricingRuleRepository,
                         VenueService venueService,
                         VenueMediaService venueMediaService,
                         ApplicationEventPublisher eventPublisher) {
        this.groundRepository = groundRepository;
        this.venueRepository = venueRepository;
        this.sportRepository = sportRepository;
        this.pricingRuleRepository = pricingRuleRepository;
        this.venueService = venueService;
        this.venueMediaService = venueMediaService;
        this.eventPublisher = eventPublisher;
    }

    @Transactional
    public GroundResponse createGround(UUID userId, UUID venueId, CreateGroundRequest request) {
        Venue venue = venueRepository.findByIdActive(venueId)
                .orElseThrow(() -> new ResourceNotFoundException("Venue not found"));

        venueService.verifyTenantAccess(userId, venue.getTenant().getId(), true);

        if (groundRepository.existsByVenueIdAndNameIgnoreCaseAndDeletedAtIsNull(venueId, request.getName().trim())) {
            throw new DuplicateResourceException("A ground with name '" + request.getName() + "' already exists at this venue.");
        }

        Sport sport = sportRepository.findById(request.getSportId())
                .orElseThrow(() -> new ResourceNotFoundException("Sport not found"));

        if (!sport.isActive()) {
            throw new IllegalArgumentException("Selected sport is currently inactive.");
        }

        if (request.getCapacity() <= 0) {
            throw new IllegalArgumentException("Capacity must be greater than zero.");
        }

        Ground ground = new Ground(
                venue,
                venue.getTenant(),
                sport,
                request.getName().trim(),
                request.getDescription() != null ? request.getDescription().trim() : null,
                request.getGroundType() != null ? request.getGroundType() : GroundType.OUTDOOR,
                request.getSurfaceType() != null ? request.getSurfaceType().trim() : null,
                request.getCapacity()
        );

        Ground saved = groundRepository.save(ground);
        venueService.ensureDefaultOperatingHours(venue);
        List<String> sportCodes = groundRepository.findAllByVenueIdActive(venueId).stream()
                .filter(g -> g.getGroundStatus() == GroundStatus.ACTIVE)
                .map(g -> g.getSport().getCode())
                .collect(Collectors.toList());
        venueMediaService.ensureVenueCoverImage(venue.getId(), venue.getName(), venue.getDescription(), sportCodes);
        if (venue.getVenueStatus() == VenueStatus.ACTIVE && !venue.isPublished()) {
            venue.setPublished(true);
            venue.setUpdatedAt(Instant.now());
            venueRepository.save(venue);
            venueRepository.syncLocation(venue.getId(), venue.getLongitude(), venue.getLatitude());
        }
        eventPublisher.publishEvent(CalendarChangedEvent.forVenueConfig(
                venue.getTenant().getId(), venue.getId(), saved.getId()));
        return mapToGroundResponse(saved);
    }

    @Transactional(readOnly = true)
    public List<GroundResponse> listGroundsByVenue(UUID userId, UUID venueId) {
        Venue venue = venueRepository.findByIdActive(venueId)
                .orElseThrow(() -> new ResourceNotFoundException("Venue not found"));

        venueService.verifyTenantAccess(userId, venue.getTenant().getId(), false);

        return groundRepository.findAllByVenueIdActive(venueId)
                .stream()
                .map(this::mapToGroundResponse)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public GroundResponse getGround(UUID userId, UUID groundId) {
        Ground ground = groundRepository.findByIdActive(groundId)
                .orElseThrow(() -> new ResourceNotFoundException("Ground not found"));

        venueService.verifyTenantAccess(userId, ground.getTenant().getId(), false);
        return mapToGroundResponse(ground);
    }

    @Transactional
    public GroundResponse updateGround(UUID userId, UUID groundId, UpdateGroundRequest request) {
        Ground ground = groundRepository.findByIdActive(groundId)
                .orElseThrow(() -> new ResourceNotFoundException("Ground not found"));

        venueService.verifyTenantAccess(userId, ground.getTenant().getId(), true);

        if (request.getName() != null && !request.getName().trim().isEmpty()) {
            if (groundRepository.existsByVenueIdAndNameIgnoreCaseAndIdNotAndDeletedAtIsNull(
                    ground.getVenue().getId(), request.getName().trim(), groundId)) {
                throw new DuplicateResourceException("A ground with name '" + request.getName() + "' already exists at this venue.");
            }
            ground.setName(request.getName().trim());
        }

        if (request.getSportId() != null) {
            Sport sport = sportRepository.findById(request.getSportId())
                    .orElseThrow(() -> new ResourceNotFoundException("Sport not found"));
            ground.setSport(sport);
        }

        if (request.getDescription() != null) ground.setDescription(request.getDescription().trim());
        if (request.getGroundType() != null) ground.setGroundType(request.getGroundType());
        if (request.getSurfaceType() != null) ground.setSurfaceType(request.getSurfaceType().trim());
        if (request.getCapacity() != null) {
            if (request.getCapacity() <= 0) {
                throw new IllegalArgumentException("Capacity must be greater than zero.");
            }
            ground.setCapacity(request.getCapacity());
        }

        ground.setUpdatedAt(Instant.now());
        Ground saved = groundRepository.save(ground);
        List<String> sportCodes = groundRepository.findAllByVenueIdActive(saved.getVenue().getId()).stream()
                .filter(g -> g.getGroundStatus() == GroundStatus.ACTIVE)
                .map(g -> g.getSport().getCode())
                .collect(Collectors.toList());
        venueMediaService.ensureVenueCoverImage(
                saved.getVenue().getId(), saved.getVenue().getName(), saved.getVenue().getDescription(), sportCodes);
        eventPublisher.publishEvent(CalendarChangedEvent.forVenueConfig(
                saved.getTenant().getId(), saved.getVenue().getId(), saved.getId()));
        return mapToGroundResponse(saved);
    }

    @Transactional
    public GroundResponse updateGroundStatus(UUID userId, UUID groundId, String status) {
        Ground ground = groundRepository.findByIdActive(groundId)
                .orElseThrow(() -> new ResourceNotFoundException("Ground not found"));

        venueService.verifyTenantAccess(userId, ground.getTenant().getId(), true);

        try {
            GroundStatus newStatus = GroundStatus.valueOf(status.trim().toUpperCase());
            ground.setGroundStatus(newStatus);
            ground.setUpdatedAt(Instant.now());
            Ground saved = groundRepository.save(ground);
            eventPublisher.publishEvent(CalendarChangedEvent.forVenueConfig(
                    saved.getTenant().getId(), saved.getVenue().getId(), saved.getId()));
            return mapToGroundResponse(saved);
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("Invalid ground status: " + status);
        }
    }

    public GroundResponse mapToGroundResponse(Ground ground) {
        GroundResponse dto = new GroundResponse();
        dto.setId(ground.getId());
        dto.setVenueId(ground.getVenue().getId());
        dto.setVenueName(ground.getVenue().getName());
        dto.setTenantId(ground.getTenant().getId());
        dto.setName(ground.getName());
        dto.setDescription(ground.getDescription());
        dto.setGroundType(ground.getGroundType());
        dto.setSurfaceType(ground.getSurfaceType());
        dto.setCapacity(ground.getCapacity());
        dto.setGroundStatus(ground.getGroundStatus());
        dto.setSlotDurationMinutes(ground.getSlotDurationMinutes());
        dto.setCreatedAt(ground.getCreatedAt());
        dto.setUpdatedAt(ground.getUpdatedAt());

        Sport s = ground.getSport();
        dto.setSport(new SportResponse(s.getId(), s.getName(), s.getCode(), s.getIcon(), s.getSortOrder()));

        dto.setActivePricingRuleCount(pricingRuleRepository.findAllActiveByGroundId(ground.getId()).size());
        return dto;
    }
}
