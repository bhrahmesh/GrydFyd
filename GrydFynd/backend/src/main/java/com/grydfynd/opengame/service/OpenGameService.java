package com.grydfynd.opengame.service;

import com.grydfynd.auth.entity.User;
import com.grydfynd.auth.repository.UserRepository;
import com.grydfynd.booking.entity.BookingDetails;
import com.grydfynd.booking.exception.InvalidBookingStateException;
import com.grydfynd.booking.repository.BookingDetailsRepository;
import com.grydfynd.common.exception.ResourceNotFoundException;
import com.grydfynd.inventory.enums.ReservationStatus;
import com.grydfynd.notification.enums.NotificationCategory;
import com.grydfynd.notification.service.PlayerNotificationService;
import com.grydfynd.opengame.dto.*;
import com.grydfynd.opengame.entity.OpenGame;
import com.grydfynd.opengame.entity.OpenGameMessage;
import com.grydfynd.opengame.entity.OpenGameParticipant;
import com.grydfynd.opengame.enums.OpenGameStatus;
import com.grydfynd.opengame.enums.ParticipantStatus;
import com.grydfynd.opengame.enums.SkillLevel;
import com.grydfynd.opengame.repository.OpenGameMessageRepository;
import com.grydfynd.opengame.repository.OpenGameParticipantRepository;
import com.grydfynd.opengame.repository.OpenGameRepository;
import com.grydfynd.tenant.service.TenantAccessService;
import com.grydfynd.venue.entity.Ground;
import com.grydfynd.venue.entity.Sport;
import com.grydfynd.venue.entity.Venue;
import com.grydfynd.venue.repository.GroundRepository;
import com.grydfynd.venue.repository.SportRepository;
import com.grydfynd.venue.repository.VenueRepository;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class OpenGameService {

    private final OpenGameRepository openGameRepository;
    private final OpenGameParticipantRepository participantRepository;
    private final OpenGameMessageRepository messageRepository;
    private final BookingDetailsRepository bookingDetailsRepository;
    private final VenueRepository venueRepository;
    private final GroundRepository groundRepository;
    private final SportRepository sportRepository;
    private final UserRepository userRepository;
    private final TenantAccessService tenantAccessService;
    private final PlayerNotificationService notificationService;

    public OpenGameService(
            OpenGameRepository openGameRepository,
            OpenGameParticipantRepository participantRepository,
            OpenGameMessageRepository messageRepository,
            BookingDetailsRepository bookingDetailsRepository,
            VenueRepository venueRepository,
            GroundRepository groundRepository,
            SportRepository sportRepository,
            UserRepository userRepository,
            TenantAccessService tenantAccessService,
            PlayerNotificationService notificationService) {
        this.openGameRepository = openGameRepository;
        this.participantRepository = participantRepository;
        this.messageRepository = messageRepository;
        this.bookingDetailsRepository = bookingDetailsRepository;
        this.venueRepository = venueRepository;
        this.groundRepository = groundRepository;
        this.sportRepository = sportRepository;
        this.userRepository = userRepository;
        this.tenantAccessService = tenantAccessService;
        this.notificationService = notificationService;
    }

    @Transactional
    public OpenGameDetailResponse createOpenGame(CreateOpenGameRequest request, UUID actorUserId) {
        BookingDetails booking = bookingDetailsRepository.findByIdWithFullDetails(request.getBookingId())
                .orElseThrow(() -> new ResourceNotFoundException("Booking not found: " + request.getBookingId()));

        if (booking.getCustomer() == null || !booking.getCustomer().getId().equals(actorUserId)) {
            throw new AccessDeniedException("Only the customer who holds this booking can host an Open Game.");
        }
        if (booking.getReservation().getReservationStatus() != ReservationStatus.CONFIRMED) {
            throw new InvalidBookingStateException("Only confirmed bookings can be opened to other players.");
        }

        Instant now = Instant.now();
        if (!booking.getReservation().getEndTime().isAfter(now)) {
            throw new IllegalStateException("Cannot host an Open Game for a past booking.");
        }
        if (openGameRepository.findByBookingId(booking.getId()).isPresent()) {
            throw new IllegalStateException("An Open Game already exists for this booking.");
        }
        if (request.getHostGroupSize() >= request.getTotalSpots()) {
            throw new IllegalArgumentException(
                    "Total spots must be greater than your starting group size so at least one player can join.");
        }

        Ground ground = booking.getReservation().getGround();
        Venue venue = ground.getVenue();

        OpenGame game = new OpenGame();
        game.setBookingId(booking.getId());
        game.setTenantId(booking.getTenant().getId());
        game.setVenueId(venue.getId());
        game.setGroundId(ground.getId());
        game.setHostUserId(actorUserId);
        game.setSportId(ground.getSport().getId());
        game.setTitle(request.getTitle().trim());
        game.setDescription(trimToNull(request.getDescription()));
        game.setSkillLevel(request.getSkillLevel() != null ? request.getSkillLevel() : SkillLevel.ALL_LEVELS);
        game.setTotalSpots(request.getTotalSpots());
        game.setHostGroupSize(request.getHostGroupSize());
        game.setSpotsAvailable(request.getTotalSpots() - request.getHostGroupSize());
        game.setCostSharePaise(Math.max(0, request.getCostSharePaise()));
        game.setAutoApprove(request.isAutoApprove());
        game.setShareHostPhone(request.isShareHostPhone());
        game.setLockedByHost(false);
        game.setStatus(OpenGameStatus.OPEN);
        game.setStartTime(booking.getReservation().getStartTime());
        game.setEndTime(booking.getReservation().getEndTime());

        OpenGame saved = openGameRepository.save(game);

        OpenGameParticipant hostParticipant = new OpenGameParticipant();
        hostParticipant.setGameId(saved.getId());
        hostParticipant.setUserId(actorUserId);
        hostParticipant.setRole("HOST");
        hostParticipant.setGroupSize(request.getHostGroupSize());
        hostParticipant.setStatus(ParticipantStatus.CONFIRMED);
        hostParticipant.setNote("Game host");
        participantRepository.save(hostParticipant);

        notificationService.createSimple(
                actorUserId,
                NotificationCategory.OPEN_GAME_HOSTED,
                "Open Game Published — " + saved.getTitle(),
                "Your confirmed slot (" + booking.getBookingReference() + ") at " + venue.getName()
                        + " is now open for teammates (" + saved.getSpotsAvailable() + " open spot(s)).",
                booking.getId(),
                saved.getId(),
                "/open-games/" + saved.getId(),
                false,
                "OG:HOSTED:" + saved.getId()
        );

        return getOpenGameDetail(saved.getId(), actorUserId);
    }

    @Transactional(readOnly = true)
    public List<OpenGameSummaryResponse> listPublicGames(
            String sportFilter, String cityFilter, SkillLevel skillLevelFilter, UUID viewerUserId) {
        List<OpenGame> upcoming = openGameRepository.findUpcomingPublic(Instant.now());
        List<OpenGameSummaryResponse> summaries = buildSummaries(upcoming, viewerUserId, false);

        String normSport = trimToNull(sportFilter);
        String normCity = trimToNull(cityFilter);

        return summaries.stream()
                .filter(g -> normSport == null || normSport.equalsIgnoreCase(g.getSportName()))
                .filter(g -> normCity == null || (g.getCity() != null && g.getCity().equalsIgnoreCase(normCity)))
                .filter(g -> skillLevelFilter == null || g.getSkillLevel() == skillLevelFilter)
                .toList();
    }

    @Transactional(readOnly = true)
    public List<OpenGameSummaryResponse> getMyGames(UUID userId) {
        List<OpenGame> games = openGameRepository.findMyGames(userId);
        return buildSummaries(games, userId, false);
    }

    @Transactional(readOnly = true)
    public Optional<OpenGameSummaryResponse> findSummaryByBookingId(UUID bookingId, UUID viewerUserId) {
        return openGameRepository.findByBookingId(bookingId)
                .map(game -> buildSummaries(List.of(game), viewerUserId, false).get(0));
    }

    @Transactional(readOnly = true)
    public OpenGameDetailResponse getOpenGameDetail(UUID gameId, UUID viewerUserId) {
        OpenGame game = openGameRepository.findById(gameId)
                .orElseThrow(() -> new ResourceNotFoundException("Open Game not found: " + gameId));
        return buildDetailResponse(game, viewerUserId, false);
    }

    @Transactional
    public OpenGameDetailResponse updateOpenGame(UUID gameId, UpdateOpenGameRequest req, UUID actorUserId) {
        OpenGame game = openGameRepository.findByIdForUpdate(gameId)
                .orElseThrow(() -> new ResourceNotFoundException("Open Game not found: " + gameId));

        if (!game.getHostUserId().equals(actorUserId)) {
            throw new AccessDeniedException("Only the host can update this Open Game.");
        }
        if (game.getStatus() == OpenGameStatus.CANCELLED || !game.getEndTime().isAfter(Instant.now())) {
            throw new IllegalStateException("Cancelled or completed Open Games cannot be modified.");
        }

        if (req.getTitle() != null && !req.getTitle().isBlank()) {
            game.setTitle(req.getTitle().trim());
        }
        if (req.getDescription() != null) {
            game.setDescription(trimToNull(req.getDescription()));
        }
        if (req.getSkillLevel() != null) {
            game.setSkillLevel(req.getSkillLevel());
        }
        if (req.getCostSharePaise() != null) {
            game.setCostSharePaise(Math.max(0, req.getCostSharePaise()));
        }
        if (req.getAutoApprove() != null) {
            game.setAutoApprove(req.getAutoApprove());
        }
        if (req.getShareHostPhone() != null) {
            game.setShareHostPhone(req.getShareHostPhone());
        }

        int currentConfirmed = game.getTotalSpots() - game.getSpotsAvailable();
        if (req.getTotalSpots() != null) {
            if (req.getTotalSpots() < currentConfirmed) {
                throw new IllegalArgumentException(
                        "Total spots cannot be reduced below already confirmed players (" + currentConfirmed + ").");
            }
            game.setTotalSpots(req.getTotalSpots());
            game.setSpotsAvailable(req.getTotalSpots() - currentConfirmed);
        }

        if (req.getLockedByHost() != null) {
            game.setLockedByHost(req.getLockedByHost());
        }

        recomputeOpenStatus(game);
        if (game.isLockedByHost() && game.getStatusReason() == null) {
            game.setStatusReason("Paused by host");
        } else if (!game.isLockedByHost() && "Paused by host".equals(game.getStatusReason())) {
            game.setStatusReason(null);
        }

        openGameRepository.save(game);
        return getOpenGameDetail(gameId, actorUserId);
    }

    @Transactional
    public OpenGameDetailResponse joinOpenGame(UUID gameId, JoinOpenGameRequest request, UUID actorUserId) {
        OpenGame game = openGameRepository.findByIdForUpdate(gameId)
                .orElseThrow(() -> new ResourceNotFoundException("Open Game not found: " + gameId));

        if (game.getStatus() == OpenGameStatus.CANCELLED || game.getStatus() == OpenGameStatus.COMPLETED) {
            throw new IllegalStateException("This Open Game is no longer accepting players.");
        }
        if (game.getStatus() == OpenGameStatus.CLOSED || game.isLockedByHost()) {
            throw new IllegalStateException("Registrations for this Open Game are currently paused.");
        }
        if (!game.getEndTime().isAfter(Instant.now())) {
            throw new IllegalStateException("This Open Game has already ended.");
        }
        if (game.getHostUserId().equals(actorUserId)) {
            throw new IllegalStateException("You are already hosting this Open Game.");
        }

        // Prevent accidental double-booking into an overlapping active Open Game
        List<OpenGame> overlaps = openGameRepository.findOverlappingConfirmedGames(
                actorUserId, gameId, game.getStartTime(), game.getEndTime());
        if (!overlaps.isEmpty()) {
            throw new IllegalStateException(
                    "You already have a confirmed match ('" + overlaps.get(0).getTitle() + "') during this time slot.");
        }

        int requestedSpots = Math.max(1, request.getGroupSize());
        int maxJoinable = game.getTotalSpots() - game.getHostGroupSize();
        if (game.getSpotsAvailable() > 0 && requestedSpots > game.getSpotsAvailable()) {
            throw new IllegalArgumentException(
                    "Only " + game.getSpotsAvailable() + " open spot(s) remain in this Open Game.");
        }
        if (requestedSpots > maxJoinable) {
            throw new IllegalArgumentException(
                    "Requested group size exceeds maximum joinable spots (" + maxJoinable + ") for this game.");
        }

        Optional<OpenGameParticipant> existingOpt = participantRepository.findByGameIdAndUserId(gameId, actorUserId);
        if (existingOpt.isPresent()
                && existingOpt.get().getStatus() != ParticipantStatus.WITHDRAWN
                && existingOpt.get().getStatus() != ParticipantStatus.REJECTED) {
            throw new IllegalStateException("You have already joined or requested to join this Open Game.");
        }

        OpenGameParticipant participant = existingOpt.orElseGet(OpenGameParticipant::new);
        participant.setGameId(gameId);
        participant.setUserId(actorUserId);
        participant.setRole("PLAYER");
        participant.setGroupSize(requestedSpots);
        participant.setNote(trimToNull(request.getNote()));
        participant.setCheckedIn(false);
        participant.setCheckedInAt(null);
        participant.setJoinedAt(Instant.now());

        if (game.getSpotsAvailable() >= requestedSpots) {
            if (game.isAutoApprove()) {
                participant.setStatus(ParticipantStatus.CONFIRMED);
                game.setSpotsAvailable(game.getSpotsAvailable() - requestedSpots);
                recomputeOpenStatus(game);
            } else {
                participant.setStatus(ParticipantStatus.PENDING);
            }
        } else {
            participant.setStatus(ParticipantStatus.WAITLISTED);
        }

        participantRepository.save(participant);
        openGameRepository.save(game);

        String joinerName = userRepository.findById(actorUserId).map(User::getFullName).orElse("A player");
        String hostTitle = switch (participant.getStatus()) {
            case PENDING -> "Join Request — " + game.getTitle();
            case CONFIRMED -> "New Player Joined — " + game.getTitle();
            default -> "Waitlist Join — " + game.getTitle();
        };
        String hostSummary = switch (participant.getStatus()) {
            case CONFIRMED -> joinerName + " joined with " + requestedSpots + " spot(s) for \"" + game.getTitle() + "\".";
            case PENDING -> joinerName + " requested " + requestedSpots + " spot(s) in \"" + game.getTitle() + "\". Review and approve or decline in the match lobby.";
            default -> joinerName + " joined the waitlist (" + requestedSpots + " spot(s)) for \"" + game.getTitle() + "\".";
        };
        notificationService.createSimple(
                game.getHostUserId(),
                NotificationCategory.OPEN_GAME_JOIN_REQUEST,
                hostTitle,
                hostSummary,
                null,
                game.getId(),
                "/open-games/" + game.getId(),
                false,
                null
        );

        String joinerTitle = switch (participant.getStatus()) {
            case CONFIRMED -> "Open Game Spot Confirmed — " + game.getTitle();
            case PENDING -> "Join Request Sent — " + game.getTitle();
            default -> "Added to Waitlist — " + game.getTitle();
        };
        String joinerSummary = switch (participant.getStatus()) {
            case CONFIRMED -> "Your group (" + requestedSpots + " spot(s)) is confirmed for \"" + game.getTitle() + "\".";
            case PENDING -> "Your request for " + requestedSpots + " spot(s) was sent to the host of \"" + game.getTitle() + "\".";
            default -> "You joined the waitlist (" + requestedSpots + " spot(s)) for \"" + game.getTitle() + "\".";
        };
        notificationService.createSimple(
                actorUserId,
                NotificationCategory.OPEN_GAME_JOINED,
                joinerTitle,
                joinerSummary,
                null,
                game.getId(),
                "/open-games/" + game.getId(),
                false,
                null
        );

        return getOpenGameDetail(gameId, actorUserId);
    }

    @Transactional
    public OpenGameDetailResponse decideParticipant(
            UUID gameId, UUID participantId, ParticipantDecisionRequest decision, UUID actorUserId) {
        OpenGame game = openGameRepository.findByIdForUpdate(gameId)
                .orElseThrow(() -> new ResourceNotFoundException("Open Game not found: " + gameId));

        if (!game.getHostUserId().equals(actorUserId)) {
            throw new AccessDeniedException("Only the host can manage participants.");
        }

        OpenGameParticipant participant = participantRepository.findById(participantId)
                .orElseThrow(() -> new ResourceNotFoundException("Participant request not found: " + participantId));

        if (!participant.getGameId().equals(gameId) || "HOST".equals(participant.getRole())) {
            throw new IllegalArgumentException("Invalid participant selection for this game.");
        }

        if (decision.isApprove()) {
            if (participant.getStatus() == ParticipantStatus.CONFIRMED) {
                return getOpenGameDetail(gameId, actorUserId);
            }
            if (game.getSpotsAvailable() < participant.getGroupSize()) {
                throw new IllegalStateException(
                        "Only " + game.getSpotsAvailable() + " spots remain; cannot fit group of " + participant.getGroupSize() + ".");
            }
            participant.setStatus(ParticipantStatus.CONFIRMED);
            game.setSpotsAvailable(game.getSpotsAvailable() - participant.getGroupSize());
            recomputeOpenStatus(game);
        } else {
            if (participant.getStatus() == ParticipantStatus.CONFIRMED) {
                int maxGuestSpots = game.getTotalSpots() - game.getHostGroupSize();
                game.setSpotsAvailable(Math.min(maxGuestSpots, game.getSpotsAvailable() + participant.getGroupSize()));
                recomputeOpenStatus(game);
            }
            participant.setStatus(ParticipantStatus.REJECTED);
            participant.setCheckedIn(false);
            participant.setCheckedInAt(null);
            promoteWaitlistIfApplicable(game);
        }

        participantRepository.save(participant);
        openGameRepository.save(game);

        String msgTitle = decision.isApprove()
                ? "Join Request Approved — " + game.getTitle()
                : "Join Request Declined — " + game.getTitle();
        String msgBody = decision.isApprove()
                ? "The host approved your spot (" + participant.getGroupSize() + " player(s)) for \"" + game.getTitle() + "\"."
                : "Your spot or request for \"" + game.getTitle() + "\" was declined or removed by the host.";
        notificationService.createSimple(
                participant.getUserId(),
                decision.isApprove() ? NotificationCategory.OPEN_GAME_JOINED : NotificationCategory.OPEN_GAME_UPDATE,
                msgTitle,
                msgBody,
                null,
                game.getId(),
                "/open-games/" + game.getId(),
                false,
                null
        );

        return getOpenGameDetail(gameId, actorUserId);
    }

    @Transactional
    public OpenGameDetailResponse withdrawFromGame(UUID gameId, UUID actorUserId) {
        OpenGame game = openGameRepository.findByIdForUpdate(gameId)
                .orElseThrow(() -> new ResourceNotFoundException("Open Game not found: " + gameId));

        OpenGameParticipant participant = participantRepository.findByGameIdAndUserId(gameId, actorUserId)
                .orElseThrow(() -> new ResourceNotFoundException("You are not a participant in this Open Game."));

        if ("HOST".equals(participant.getRole())) {
            throw new IllegalStateException("Hosts cannot withdraw. Cancel the Open Game instead.");
        }

        boolean wasConfirmed = participant.getStatus() == ParticipantStatus.CONFIRMED;
        participant.setStatus(ParticipantStatus.WITHDRAWN);
        participant.setCheckedIn(false);
        participant.setCheckedInAt(null);
        participantRepository.save(participant);

        if (wasConfirmed) {
            int maxGuestSpots = game.getTotalSpots() - game.getHostGroupSize();
            game.setSpotsAvailable(Math.min(maxGuestSpots, game.getSpotsAvailable() + participant.getGroupSize()));
            recomputeOpenStatus(game);
            promoteWaitlistIfApplicable(game);
        }

        openGameRepository.save(game);
        return getOpenGameDetail(gameId, actorUserId);
    }

    @Transactional
    public OpenGameDetailResponse cancelOpenGame(UUID gameId, UUID actorUserId) {
        OpenGame game = openGameRepository.findByIdForUpdate(gameId)
                .orElseThrow(() -> new ResourceNotFoundException("Open Game not found: " + gameId));

        if (!game.getHostUserId().equals(actorUserId)) {
            throw new AccessDeniedException("Only the host can cancel this Open Game.");
        }

        game.setStatus(OpenGameStatus.CANCELLED);
        game.setStatusReason("Cancelled by host");
        openGameRepository.save(game);

        participantRepository.findByGameIdOrderByJoinedAtAsc(gameId).stream()
                .filter(p -> !p.getUserId().equals(actorUserId)
                        && (p.getStatus() == ParticipantStatus.CONFIRMED || p.getStatus() == ParticipantStatus.PENDING || p.getStatus() == ParticipantStatus.WAITLISTED))
                .forEach(p -> notificationService.createSimple(
                        p.getUserId(),
                        NotificationCategory.OPEN_GAME_UPDATE,
                        "Open Game Cancelled — " + game.getTitle(),
                        "The host cancelled \"" + game.getTitle() + "\". Check Open Games for other matches nearby.",
                        null,
                        game.getId(),
                        "/open-games",
                        false,
                        "OG_CXL:" + game.getId() + ":" + p.getUserId()
                ));

        return getOpenGameDetail(gameId, actorUserId);
    }

    @Transactional
    public OpenGameDetailResponse postPlayerMessage(
            UUID gameId, OpenGameMessageRequest request, UUID actorUserId) {
        OpenGame game = openGameRepository.findById(gameId)
                .orElseThrow(() -> new ResourceNotFoundException("Open Game not found: " + gameId));

        if (game.getStatus() == OpenGameStatus.CANCELLED) {
            throw new IllegalStateException("Cannot post messages to a cancelled Open Game.");
        }

        boolean isHost = game.getHostUserId().equals(actorUserId);
        boolean isConfirmed = participantRepository.findByGameIdAndUserId(gameId, actorUserId)
                .map(p -> p.getStatus() == ParticipantStatus.CONFIRMED)
                .orElse(false);

        if (!isHost && !isConfirmed) {
            throw new AccessDeniedException("Only the host and confirmed players can post in the match lobby.");
        }

        OpenGameMessage msg = new OpenGameMessage();
        msg.setGameId(gameId);
        msg.setSenderUserId(actorUserId);
        msg.setSenderRole(isHost ? "HOST" : "PLAYER");
        msg.setMessage(request.getMessage().trim());
        messageRepository.save(msg);

        return buildDetailResponse(game, actorUserId, false);
    }

    @Transactional(readOnly = true)
    public List<OwnerOpenGameResponse> getTenantOpenGames(UUID tenantId, UUID actorUserId) {
        tenantAccessService.requireCalendarReadAccess(actorUserId, tenantId);
        List<OpenGame> games = openGameRepository.findByTenantIdRecentAndUpcoming(
                tenantId, Instant.now().minusSeconds(48L * 3600L));
        if (games.isEmpty()) {
            return List.of();
        }

        List<UUID> gameIds = games.stream().map(OpenGame::getId).toList();
        Map<UUID, Venue> venues = venueRepository.findAllById(
                games.stream().map(OpenGame::getVenueId).collect(Collectors.toSet()))
                .stream().collect(Collectors.toMap(Venue::getId, Function.identity()));
        Map<UUID, Ground> grounds = groundRepository.findAllById(
                games.stream().map(OpenGame::getGroundId).collect(Collectors.toSet()))
                .stream().collect(Collectors.toMap(Ground::getId, Function.identity()));
        Map<UUID, Sport> sports = sportRepository.findAllById(
                games.stream().map(OpenGame::getSportId).collect(Collectors.toSet()))
                .stream().collect(Collectors.toMap(Sport::getId, Function.identity()));
        Map<UUID, User> hosts = userRepository.findAllById(
                games.stream().map(OpenGame::getHostUserId).collect(Collectors.toSet()))
                .stream().collect(Collectors.toMap(User::getId, Function.identity()));
        Map<UUID, BookingDetails> bookings = bookingDetailsRepository.findAllById(
                games.stream().map(OpenGame::getBookingId).collect(Collectors.toSet()))
                .stream().collect(Collectors.toMap(BookingDetails::getId, Function.identity()));
        Map<UUID, List<OpenGameParticipant>> partsByGame = participantRepository.findByGameIdIn(gameIds)
                .stream().collect(Collectors.groupingBy(OpenGameParticipant::getGameId));

        Instant now = Instant.now();
        return games.stream().map(game -> {
            Venue v = venues.get(game.getVenueId());
            Ground g = grounds.get(game.getGroundId());
            Sport s = sports.get(game.getSportId());
            User host = hosts.get(game.getHostUserId());
            BookingDetails b = bookings.get(game.getBookingId());
            List<OpenGameParticipant> parts = partsByGame.getOrDefault(game.getId(), List.of());

            int pending = (int) parts.stream().filter(p -> p.getStatus() == ParticipantStatus.PENDING).count();
            int checkedIn = parts.stream()
                    .filter(p -> p.getStatus() == ParticipantStatus.CONFIRMED && p.isCheckedIn())
                    .mapToInt(OpenGameParticipant::getGroupSize)
                    .sum();

            OwnerOpenGameResponse res = new OwnerOpenGameResponse();
            res.setGameId(game.getId());
            res.setBookingId(game.getBookingId());
            res.setBookingReference(b != null ? b.getBookingReference() : null);
            res.setVenueId(game.getVenueId());
            res.setVenueName(v != null ? v.getName() : "Venue");
            res.setGroundId(game.getGroundId());
            res.setGroundName(g != null ? g.getName() : "Ground");
            res.setSportName(s != null ? s.getName() : "Sport");
            res.setTitle(game.getTitle());
            res.setSkillLevel(game.getSkillLevel());
            res.setHostName(host != null ? host.getFullName() : "Player");
            res.setHostPhone(host != null ? host.getPhone() : null);
            res.setTotalSpots(game.getTotalSpots());
            res.setConfirmedPlayers(game.getTotalSpots() - game.getSpotsAvailable());
            res.setPendingRequests(pending);
            res.setCheckedInPlayers(checkedIn);
            res.setSpotsAvailable(game.getSpotsAvailable());
            res.setCostShareDisplay(game.getCostSharePaise() == 0
                    ? "Host covered"
                    : "₹" + (game.getCostSharePaise() / 100));
            res.setAutoApprove(game.isAutoApprove());
            res.setStatusReason(game.getStatusReason());
            res.setStatus(effectiveStatus(game, now));
            res.setStartTime(game.getStartTime());
            res.setEndTime(game.getEndTime());
            res.setTimezone(v != null ? v.getTimezone() : "Asia/Kolkata");
            return res;
        }).toList();
    }

    @Transactional(readOnly = true)
    public OpenGameDetailResponse getTenantOpenGameDetail(UUID tenantId, UUID gameId, UUID actorUserId) {
        tenantAccessService.requireCalendarReadAccess(actorUserId, tenantId);
        OpenGame game = loadTenantScopedGame(tenantId, gameId, false);
        return buildDetailResponse(game, actorUserId, true);
    }

    @Transactional
    public OpenGameDetailResponse updateTenantOpenGameStatus(
            UUID tenantId, UUID gameId, OwnerOpenGameStatusRequest request, UUID actorUserId) {
        tenantAccessService.requireOperationalMutationAccess(actorUserId, tenantId);
        OpenGame game = loadTenantScopedGame(tenantId, gameId, true);

        if (game.getStatus() == OpenGameStatus.CANCELLED && request.getStatus() != OpenGameStatus.CANCELLED) {
            throw new IllegalStateException("Cancelled Open Games cannot be reopened.");
        }

        String reason = trimToNull(request.getReason());
        switch (request.getStatus()) {
            case CLOSED -> {
                game.setLockedByHost(true);
                game.setStatus(OpenGameStatus.CLOSED);
                game.setStatusReason(reason != null ? reason : "Paused by venue management");
            }
            case OPEN -> {
                game.setLockedByHost(false);
                game.setStatusReason(reason);
                recomputeOpenStatus(game);
            }
            case CANCELLED -> {
                game.setStatus(OpenGameStatus.CANCELLED);
                game.setStatusReason(reason != null ? reason : "Cancelled by venue management");
            }
            default -> throw new IllegalArgumentException("Venue management can set status to OPEN, CLOSED, or CANCELLED.");
        }

        openGameRepository.save(game);
        return buildDetailResponse(game, actorUserId, true);
    }

    @Transactional
    public OpenGameDetailResponse checkInTenantParticipant(
            UUID tenantId, UUID gameId, UUID participantId, OwnerCheckInRequest request, UUID actorUserId) {
        TenantAccessService.PosAccessContext ctx = tenantAccessService.requirePosAccess(actorUserId, tenantId);
        OpenGame game = loadTenantScopedGame(tenantId, gameId, false);
        Ground ground = groundRepository.findByIdActive(game.getGroundId())
                .orElseThrow(() -> new ResourceNotFoundException("Ground not found"));
        tenantAccessService.requireGroundScope(ctx, ground, tenantId);

        OpenGameParticipant participant = participantRepository.findById(participantId)
                .orElseThrow(() -> new ResourceNotFoundException("Participant not found: " + participantId));
        if (!participant.getGameId().equals(gameId) || participant.getStatus() != ParticipantStatus.CONFIRMED) {
            throw new IllegalStateException("Only confirmed participants can be checked in at the venue.");
        }

        participant.setCheckedIn(request.isCheckedIn());
        participant.setCheckedInAt(request.isCheckedIn() ? Instant.now() : null);
        participantRepository.save(participant);

        return buildDetailResponse(game, actorUserId, true);
    }

    @Transactional
    public OpenGameDetailResponse postTenantMessage(
            UUID tenantId, UUID gameId, OpenGameMessageRequest request, UUID actorUserId) {
        tenantAccessService.requireCalendarReadAccess(actorUserId, tenantId);
        OpenGame game = loadTenantScopedGame(tenantId, gameId, false);
        if (game.getStatus() == OpenGameStatus.CANCELLED) {
            throw new IllegalStateException("Cannot post venue notes to a cancelled Open Game.");
        }

        OpenGameMessage msg = new OpenGameMessage();
        msg.setGameId(gameId);
        msg.setSenderUserId(actorUserId);
        msg.setSenderRole("VENUE_STAFF");
        msg.setMessage(request.getMessage().trim());
        messageRepository.save(msg);

        return buildDetailResponse(game, actorUserId, true);
    }

    private OpenGame loadTenantScopedGame(UUID tenantId, UUID gameId, boolean forUpdate) {
        OpenGame game = (forUpdate ? openGameRepository.findByIdForUpdate(gameId) : openGameRepository.findById(gameId))
                .orElseThrow(() -> new ResourceNotFoundException("Open Game not found: " + gameId));
        if (!game.getTenantId().equals(tenantId)) {
            throw new AccessDeniedException("Open Game does not belong to this facility.");
        }
        return game;
    }

    private OpenGameDetailResponse buildDetailResponse(OpenGame game, UUID viewerUserId, boolean viewerIsVenueStaff) {
        OpenGameSummaryResponse summary = buildSummaries(List.of(game), viewerUserId, viewerIsVenueStaff).get(0);
        List<OpenGameParticipant> participants = participantRepository.findByGameIdOrderByJoinedAtAsc(game.getId());

        boolean viewerIsHost = viewerUserId != null && game.getHostUserId().equals(viewerUserId);
        boolean viewerIsConfirmed = viewerUserId != null && participants.stream()
                .anyMatch(p -> p.getUserId().equals(viewerUserId) && p.getStatus() == ParticipantStatus.CONFIRMED);
        boolean viewerHasFullAdmin = viewerIsHost || viewerIsVenueStaff;

        Set<UUID> userIds = participants.stream().map(OpenGameParticipant::getUserId).collect(Collectors.toSet());
        List<OpenGameMessage> rawMessages = (viewerHasFullAdmin || viewerIsConfirmed)
                ? messageRepository.findByGameIdOrderByCreatedAtAsc(game.getId())
                : List.of();
        rawMessages.forEach(m -> userIds.add(m.getSenderUserId()));

        Map<UUID, User> usersById = userRepository.findAllById(userIds).stream()
                .collect(Collectors.toMap(User::getId, Function.identity()));

        // Strict privacy filtering of participant rows:
        // - Host & Venue Staff: see full confirmed, pending, and waitlisted entries + contact phone for coordination/gate check-in.
        // - Confirmed non-host player: sees confirmed squad with initials only (full name for self), NO co-player phone numbers, plus own entry.
        // - Unjoined / Public / Pending viewer: sees ONLY anonymized Host entry + their own status entry (if any). Never sees other players.
        List<OpenGameDetailResponse.ParticipantDto> dtos = participants.stream()
                .filter(p -> {
                    boolean isSelf = viewerUserId != null && p.getUserId().equals(viewerUserId);
                    if (viewerHasFullAdmin) {
                        return p.getStatus() != ParticipantStatus.WITHDRAWN;
                    }
                    if (viewerIsConfirmed) {
                        return p.getStatus() == ParticipantStatus.CONFIRMED || isSelf;
                    }
                    return "HOST".equals(p.getRole()) || isSelf;
                })
                .map(p -> {
                    boolean isSelf = viewerUserId != null && p.getUserId().equals(viewerUserId);
                    boolean revealFullName = viewerHasFullAdmin || isSelf;
                    boolean canSeePhone = viewerHasFullAdmin || isSelf
                            || (viewerIsConfirmed && "HOST".equals(p.getRole()) && game.isShareHostPhone());

                    User u = usersById.get(p.getUserId());
                    OpenGameDetailResponse.ParticipantDto dto = new OpenGameDetailResponse.ParticipantDto();
                    dto.setParticipantId(p.getId());
                    dto.setUserId(viewerHasFullAdmin || isSelf ? p.getUserId() : null);
                    dto.setPlayerName(u != null ? formatDisplayName(u.getFullName(), revealFullName) : "Player");
                    dto.setPlayerPhone(canSeePhone && u != null ? u.getPhone() : null);
                    dto.setRole(p.getRole());
                    dto.setGroupSize(p.getGroupSize());
                    dto.setStatus(p.getStatus());
                    dto.setNote((viewerHasFullAdmin || viewerIsConfirmed || isSelf) ? p.getNote() : null);
                    dto.setCheckedIn(p.isCheckedIn());
                    dto.setCheckedInAt(p.getCheckedInAt());
                    dto.setJoinedAt(p.getJoinedAt());
                    return dto;
                })
                .toList();

        List<OpenGameMessageResponse> messageDtos = rawMessages.stream().map(m -> {
            User sender = usersById.get(m.getSenderUserId());
            boolean isSelf = viewerUserId != null && m.getSenderUserId().equals(viewerUserId);
            boolean isVenueMsg = "VENUE_STAFF".equals(m.getSenderRole());
            OpenGameMessageResponse mr = new OpenGameMessageResponse();
            mr.setMessageId(m.getId());
            mr.setSenderUserId(viewerHasFullAdmin || isSelf ? m.getSenderUserId() : null);
            mr.setSenderName(isVenueMsg
                    ? "Venue Desk"
                    : (sender != null ? formatDisplayName(sender.getFullName(), viewerHasFullAdmin || isSelf) : "Player"));
            mr.setSenderRole(m.getSenderRole());
            mr.setMessage(m.getMessage());
            mr.setCreatedAt(m.getCreatedAt());
            mr.setMine(isSelf);
            return mr;
        }).toList();

        OpenGameDetailResponse response = new OpenGameDetailResponse(summary, dtos);
        response.setMessages(messageDtos);
        response.setViewerIsHost(viewerIsHost);
        response.setViewerIsConfirmed(viewerIsConfirmed);
        response.setViewerCanSeeRoster(viewerHasFullAdmin || viewerIsConfirmed);
        response.setViewerCanSeeContacts(viewerHasFullAdmin);
        return response;
    }

    private List<OpenGameSummaryResponse> buildSummaries(
            List<OpenGame> games, UUID viewerUserId, boolean viewerIsVenueStaff) {
        if (games.isEmpty()) {
            return List.of();
        }

        Instant now = Instant.now();
        List<UUID> gameIds = games.stream().map(OpenGame::getId).toList();
        Map<UUID, Venue> venues = venueRepository.findAllById(
                games.stream().map(OpenGame::getVenueId).collect(Collectors.toSet()))
                .stream().collect(Collectors.toMap(Venue::getId, Function.identity()));
        Map<UUID, Ground> grounds = groundRepository.findAllById(
                games.stream().map(OpenGame::getGroundId).collect(Collectors.toSet()))
                .stream().collect(Collectors.toMap(Ground::getId, Function.identity()));
        Map<UUID, Sport> sports = sportRepository.findAllById(
                games.stream().map(OpenGame::getSportId).collect(Collectors.toSet()))
                .stream().collect(Collectors.toMap(Sport::getId, Function.identity()));
        Map<UUID, User> hosts = userRepository.findAllById(
                games.stream().map(OpenGame::getHostUserId).collect(Collectors.toSet()))
                .stream().collect(Collectors.toMap(User::getId, Function.identity()));
        Map<UUID, BookingDetails> bookings = bookingDetailsRepository.findAllById(
                games.stream().map(OpenGame::getBookingId).collect(Collectors.toSet()))
                .stream().collect(Collectors.toMap(BookingDetails::getId, Function.identity()));
        Map<UUID, List<OpenGameParticipant>> participantsByGame = participantRepository.findByGameIdIn(gameIds)
                .stream().collect(Collectors.groupingBy(OpenGameParticipant::getGameId));

        return games.stream().map(game -> {
            Venue v = venues.get(game.getVenueId());
            Ground g = grounds.get(game.getGroundId());
            Sport s = sports.get(game.getSportId());
            User host = hosts.get(game.getHostUserId());
            BookingDetails b = bookings.get(game.getBookingId());
            List<OpenGameParticipant> parts = participantsByGame.getOrDefault(game.getId(), List.of());

            boolean viewerIsHost = viewerUserId != null && game.getHostUserId().equals(viewerUserId);
            boolean viewerIsConfirmed = viewerUserId != null && parts.stream()
                    .anyMatch(p -> p.getUserId().equals(viewerUserId) && p.getStatus() == ParticipantStatus.CONFIRMED);
            boolean viewerHasPrivilege = viewerIsHost || viewerIsVenueStaff;

            int confirmedSpots = parts.stream()
                    .filter(p -> p.getStatus() == ParticipantStatus.CONFIRMED)
                    .mapToInt(OpenGameParticipant::getGroupSize)
                    .sum();
            int pendingCount = (int) parts.stream()
                    .filter(p -> p.getStatus() == ParticipantStatus.PENDING)
                    .count();
            int waitlistCount = (int) parts.stream()
                    .filter(p -> p.getStatus() == ParticipantStatus.WAITLISTED)
                    .count();

            OpenGameParticipant viewerPart = viewerUserId == null ? null : parts.stream()
                    .filter(p -> p.getUserId().equals(viewerUserId) && p.getStatus() != ParticipantStatus.WITHDRAWN)
                    .findFirst().orElse(null);

            OpenGameSummaryResponse res = new OpenGameSummaryResponse();
            res.setGameId(game.getId());
            res.setBookingId(viewerHasPrivilege ? game.getBookingId() : null);
            res.setBookingReference(viewerHasPrivilege && b != null ? b.getBookingReference() : null);
            res.setVenueId(game.getVenueId());
            res.setVenueName(v != null ? v.getName() : "Venue");
            res.setCity(v != null ? v.getCity() : null);
            res.setGroundId(game.getGroundId());
            res.setGroundName(g != null ? g.getName() : "Ground");
            res.setSportName(s != null ? s.getName() : "Sport");
            res.setTitle(game.getTitle());
            res.setDescription(game.getDescription());
            res.setSkillLevel(game.getSkillLevel());
            res.setTotalSpots(game.getTotalSpots());
            res.setHostGroupSize(game.getHostGroupSize());
            res.setSpotsAvailable(game.getSpotsAvailable());
            res.setConfirmedCount(confirmedSpots > 0 ? confirmedSpots : (game.getTotalSpots() - game.getSpotsAvailable()));
            res.setPendingCount(viewerHasPrivilege ? pendingCount : 0);
            res.setWaitlistCount(waitlistCount);
            res.setCostSharePaise(game.getCostSharePaise());
            res.setCostShareDisplay(game.getCostSharePaise() == 0
                    ? "Free / Host covered"
                    : "₹" + (game.getCostSharePaise() / 100));
            res.setAutoApprove(game.isAutoApprove());
            res.setShareHostPhone(game.isShareHostPhone());
            res.setLockedByHost(game.isLockedByHost());
            res.setStatusReason(game.getStatusReason());
            res.setStatus(effectiveStatus(game, now));
            res.setStartTime(game.getStartTime());
            res.setEndTime(game.getEndTime());
            res.setTimezone(v != null ? v.getTimezone() : "Asia/Kolkata");
            res.setHostUserId(viewerHasPrivilege ? game.getHostUserId() : null);
            res.setHostName(host != null ? formatDisplayName(host.getFullName(), viewerHasPrivilege) : "Host");
            res.setHostPhone((viewerHasPrivilege || (viewerIsConfirmed && game.isShareHostPhone())) && host != null
                    ? host.getPhone()
                    : null);
            if (viewerPart != null) {
                res.setMyStatus(viewerPart.getStatus());
                res.setMyRole(viewerPart.getRole());
                res.setMyGroupSize(viewerPart.getGroupSize());
            }
            return res;
        }).toList();
    }

    private OpenGameStatus effectiveStatus(OpenGame game, Instant now) {
        if (game.getStatus() == OpenGameStatus.CANCELLED) {
            return OpenGameStatus.CANCELLED;
        }
        if (!game.getEndTime().isAfter(now)) {
            return OpenGameStatus.COMPLETED;
        }
        return game.getStatus();
    }

    private void recomputeOpenStatus(OpenGame game) {
        if (game.getStatus() == OpenGameStatus.CANCELLED || game.getStatus() == OpenGameStatus.COMPLETED) {
            return;
        }
        if (game.isLockedByHost()) {
            game.setStatus(OpenGameStatus.CLOSED);
        } else if (game.getSpotsAvailable() <= 0) {
            game.setStatus(OpenGameStatus.FULL);
        } else {
            game.setStatus(OpenGameStatus.OPEN);
        }
    }

    private void promoteWaitlistIfApplicable(OpenGame game) {
        if (!game.isAutoApprove()
                || game.isLockedByHost()
                || game.getStatus() == OpenGameStatus.CANCELLED
                || game.getStatus() == OpenGameStatus.CLOSED) {
            return;
        }
        List<OpenGameParticipant> waitlisted = participantRepository
                .findByGameIdAndStatusOrderByJoinedAtAsc(game.getId(), ParticipantStatus.WAITLISTED);
        for (OpenGameParticipant candidate : waitlisted) {
            if (game.getSpotsAvailable() >= candidate.getGroupSize()) {
                candidate.setStatus(ParticipantStatus.CONFIRMED);
                participantRepository.save(candidate);
                game.setSpotsAvailable(game.getSpotsAvailable() - candidate.getGroupSize());
                notificationService.createSimple(
                        candidate.getUserId(),
                        NotificationCategory.OPEN_GAME_UPDATE,
                        "Spot Opened! — " + game.getTitle(),
                        "A spot opened up and your waitlist entry (" + candidate.getGroupSize()
                                + " spot(s)) is now confirmed for \"" + game.getTitle() + "\".",
                        null,
                        game.getId(),
                        "/open-games/" + game.getId(),
                        false,
                        null
                );
                recomputeOpenStatus(game);
                if (game.getSpotsAvailable() == 0) {
                    break;
                }
            }
        }
    }

    private String formatDisplayName(String fullName, boolean revealFull) {
        if (fullName == null || fullName.isBlank()) {
            return "Player";
        }
        String trimmed = fullName.trim();
        if (revealFull) {
            return trimmed;
        }
        String[] parts = trimmed.split("\\s+");
        if (parts.length == 1) {
            return parts[0];
        }
        return parts[0] + " " + Character.toUpperCase(parts[parts.length - 1].charAt(0)) + ".";
    }

    private String trimToNull(String val) {
        if (val == null) return null;
        String trimmed = val.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
