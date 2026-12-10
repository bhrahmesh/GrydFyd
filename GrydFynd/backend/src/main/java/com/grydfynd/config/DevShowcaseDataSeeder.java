package com.grydfynd.config;

import com.grydfynd.auth.entity.User;
import com.grydfynd.auth.repository.UserRepository;
import com.grydfynd.booking.entity.BookingDetails;
import com.grydfynd.booking.enums.BookingSource;
import com.grydfynd.booking.repository.BookingDetailsRepository;
import com.grydfynd.booking.service.BookingCancellationService;
import com.grydfynd.booking.service.CancellationPolicyService;
import com.grydfynd.booking.service.ReservationAcquisitionService;
import com.grydfynd.financial.documents.DocumentGenerationService;
import com.grydfynd.financial.documents.DocumentGenerationWorker;
import com.grydfynd.financial.posting.FinancialPostingService;
import com.grydfynd.financial.posting.FinancialPostingWorker;
import com.grydfynd.financial.settlement.SettlementBatchService;
import com.grydfynd.financial.settlement.entity.SettlementBatch;
import com.grydfynd.financial.settlement.repository.SettlementBatchRepository;
import com.grydfynd.inventory.dto.CreateMaintenanceBlockRequest;
import com.grydfynd.inventory.entity.InventoryReservation;
import com.grydfynd.inventory.entity.MaintenanceDetails;
import com.grydfynd.inventory.enums.ReservationStatus;
import com.grydfynd.inventory.enums.ReservationType;
import com.grydfynd.inventory.repository.InventoryReservationRepository;
import com.grydfynd.inventory.repository.MaintenanceDetailsRepository;
import com.grydfynd.inventory.service.MaintenanceService;
import com.grydfynd.opengame.dto.CreateOpenGameRequest;
import com.grydfynd.opengame.dto.JoinOpenGameRequest;
import com.grydfynd.opengame.dto.OpenGameDetailResponse;
import com.grydfynd.opengame.enums.SkillLevel;
import com.grydfynd.opengame.repository.OpenGameRepository;
import com.grydfynd.opengame.service.OpenGameService;
import com.grydfynd.payment.entity.PaymentRecord;
import com.grydfynd.payment.enums.BookingPaymentOutcome;
import com.grydfynd.payment.enums.PaymentMethod;
import com.grydfynd.payment.enums.PaymentRecordStatus;
import com.grydfynd.payment.enums.PaymentVerificationType;
import com.grydfynd.payment.repository.PaymentRecordRepository;
import com.grydfynd.pos.dto.CreateAssistedBookingRequest;
import com.grydfynd.pos.service.AssistedBookingService;
import com.grydfynd.venue.entity.Ground;
import com.grydfynd.venue.entity.PricingRule;
import com.grydfynd.venue.repository.GroundRepository;
import com.grydfynd.venue.repository.PricingRuleRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.data.domain.PageRequest;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Seeds realistic demo accounts, confirmed online bookings, walk-in/phone/WhatsApp POS
 * bookings, maintenance blocks, cancellations/refunds, financial ledger postings, settlement
 * batches, PDF financial documents, and Open Games across showcase and active dev owner tenants.
 */
@Component
@Profile("dev")
@Order(60)
public class DevShowcaseDataSeeder implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(DevShowcaseDataSeeder.class);
    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");

    private final NamedParameterJdbcTemplate jdbc;
    private final PasswordEncoder passwordEncoder;
    private final TransactionTemplate txTemplate;
    private final UserRepository userRepository;
    private final GroundRepository groundRepository;
    private final PricingRuleRepository pricingRuleRepository;
    private final InventoryReservationRepository reservationRepository;
    private final MaintenanceDetailsRepository maintenanceDetailsRepository;
    private final BookingDetailsRepository bookingDetailsRepository;
    private final PaymentRecordRepository paymentRecordRepository;
    private final ReservationAcquisitionService acquisitionService;
    private final CancellationPolicyService cancellationPolicyService;
    private final FinancialPostingService financialPostingService;
    private final FinancialPostingWorker financialPostingWorker;
    private final SettlementBatchService settlementBatchService;
    private final SettlementBatchRepository settlementBatchRepository;
    private final DocumentGenerationService documentGenerationService;
    private final DocumentGenerationWorker documentGenerationWorker;
    private final AssistedBookingService assistedBookingService;
    private final MaintenanceService maintenanceService;
    private final BookingCancellationService cancellationService;
    private final OpenGameService openGameService;
    private final OpenGameRepository openGameRepository;

    public DevShowcaseDataSeeder(
            NamedParameterJdbcTemplate jdbc,
            PasswordEncoder passwordEncoder,
            PlatformTransactionManager txManager,
            UserRepository userRepository,
            GroundRepository groundRepository,
            PricingRuleRepository pricingRuleRepository,
            InventoryReservationRepository reservationRepository,
            MaintenanceDetailsRepository maintenanceDetailsRepository,
            BookingDetailsRepository bookingDetailsRepository,
            PaymentRecordRepository paymentRecordRepository,
            ReservationAcquisitionService acquisitionService,
            CancellationPolicyService cancellationPolicyService,
            FinancialPostingService financialPostingService,
            FinancialPostingWorker financialPostingWorker,
            SettlementBatchService settlementBatchService,
            SettlementBatchRepository settlementBatchRepository,
            DocumentGenerationService documentGenerationService,
            DocumentGenerationWorker documentGenerationWorker,
            AssistedBookingService assistedBookingService,
            MaintenanceService maintenanceService,
            BookingCancellationService cancellationService,
            OpenGameService openGameService,
            OpenGameRepository openGameRepository) {
        this.jdbc = jdbc;
        this.passwordEncoder = passwordEncoder;
        this.txTemplate = new TransactionTemplate(txManager);
        this.userRepository = userRepository;
        this.groundRepository = groundRepository;
        this.pricingRuleRepository = pricingRuleRepository;
        this.reservationRepository = reservationRepository;
        this.maintenanceDetailsRepository = maintenanceDetailsRepository;
        this.bookingDetailsRepository = bookingDetailsRepository;
        this.paymentRecordRepository = paymentRecordRepository;
        this.acquisitionService = acquisitionService;
        this.cancellationPolicyService = cancellationPolicyService;
        this.financialPostingService = financialPostingService;
        this.financialPostingWorker = financialPostingWorker;
        this.settlementBatchService = settlementBatchService;
        this.settlementBatchRepository = settlementBatchRepository;
        this.documentGenerationService = documentGenerationService;
        this.documentGenerationWorker = documentGenerationWorker;
        this.assistedBookingService = assistedBookingService;
        this.maintenanceService = maintenanceService;
        this.cancellationService = cancellationService;
        this.openGameService = openGameService;
        this.openGameRepository = openGameRepository;
    }

    @Override
    public void run(ApplicationArguments args) {
        try {
            User showcaseOwner = ensureShowcaseUsersAndTeam();
            if (showcaseOwner == null) {
                log.warn("DevShowcaseDataSeeder skipped: showcase owner/tenant not found");
                return;
            }

            User arjun = userRepository.findByEmailActive("player@grydfynd.in").orElseThrow();
            User kabir = userRepository.findByEmailActive("kabir@grydfynd.in").orElseThrow();
            User priya = userRepository.findByEmailActive("priya@grydfynd.in").orElseThrow();
            User siddharth = userRepository.findByEmailActive("siddharth@grydfynd.in").orElseThrow();
            User staff = userRepository.findByEmailActive("staff@grydfynd.in").orElseThrow();

            UUID showcaseTenantId = findTenantIdByName("GrydFynd Showcase Arenas");
            if (showcaseTenantId != null) {
                seedShowcaseArenasData(showcaseTenantId, showcaseOwner, arjun, kabir, priya, siddharth, staff);
                finalizeFinanceForTenant(showcaseTenantId, showcaseOwner);
            }

            UUID greenfieldTenantId = findTenantIdByName("Greenfield Sports Arena");
            if (greenfieldTenantId != null) {
                User greenfieldOwner = findTenantOwnerUser(greenfieldTenantId);
                if (greenfieldOwner != null) {
                    seedGreenfieldSportsArenaData(greenfieldTenantId, greenfieldOwner, arjun, kabir, priya, siddharth, staff);
                    finalizeFinanceForTenant(greenfieldTenantId, greenfieldOwner);
                }
            }

            log.info("DevShowcaseDataSeeder completed cleanly");
        } catch (Exception ex) {
            log.warn("DevShowcaseDataSeeder encountered non-fatal issue: {}", ex.getMessage());
        }
    }

    private void seedShowcaseArenasData(
            UUID tenantId, User owner, User arjun, User kabir, User priya, User siddharth, User staff) {
        Ground mumbaiCricket = findGround("wankhede-box-cricket-mumbai", "CRICKET");
        Ground mumbaiFootball = findGround("wankhede-box-cricket-mumbai", "FOOTBALL");
        Ground hyderabadBadminton = findGround("hitech-smash-badminton-hyderabad", "BADMINTON");
        Ground gurugramPickleball = findGround("cyberhub-pickleball-gurugram", "PICKLEBALL");
        Ground puneTennis = findGround("deccan-ace-tennis-pune", "TENNIS");
        Ground chennaiBasketball = findGround("marina-hoop-complex-chennai", "BASKETBALL");

        LocalDate today = LocalDate.now(IST);
        LocalDate d1 = today.plusDays(1);
        LocalDate d2 = today.plusDays(2);
        LocalDate d3 = today.plusDays(3);
        LocalDate d4 = today.plusDays(4);

        if (openGameRepository.count() == 0) {
            if (mumbaiCricket != null) {
                BookingDetails b1 = createOnlineConfirmedBooking(
                        mumbaiCricket, arjun, d1, 18, "GF-SHW101", "Team warm-up before corporate league");
                OpenGameDetailResponse og1 = createOpenGameSafe(
                        b1.getId(), arjun.getId(),
                        "Evening 6v6 Box Cricket Match",
                        "Friendly high-energy 6v6 box cricket under the floodlights. Soft leather-feel tennis balls provided at turf.",
                        SkillLevel.INTERMEDIATE, 12, 4, 15000, true);
                if (og1 != null) {
                    joinSafe(og1.getGame().getGameId(), kabir.getId(), 2, "Bringing 1 bowler with me!");
                    joinSafe(og1.getGame().getGameId(), priya.getId(), 1, "Can keep wickets or bat top order");
                }
            }

            if (mumbaiFootball != null) {
                BookingDetails b2 = createOnlineConfirmedBooking(
                        mumbaiFootball, kabir, d1, 20, "GF-SHW102", "Night turf match with bibs & spare balls");
                OpenGameDetailResponse og2 = createOpenGameSafe(
                        b2.getId(), kabir.getId(),
                        "Floodlit 6v6 Football Friendly",
                        "Balanced 6v6 turf kickabout. Turf shoes/flats recommended. Bibs and water cooler ready on pitch.",
                        SkillLevel.ALL_LEVELS, 12, 5, 18000, false);
                if (og2 != null) {
                    joinSafe(og2.getGame().getGameId(), priya.getId(), 2, "2 midfielders looking for an evening game");
                }
            }

            if (hyderabadBadminton != null) {
                BookingDetails b3 = createOnlineConfirmedBooking(
                        hyderabadBadminton, priya, d2, 19, "GF-SHW103", "Doubles session on Court 1");
                createOpenGameSafe(
                        b3.getId(), priya.getId(),
                        "Competitive Doubles Rotation — Court 1",
                        "Looking for 2 intermediate/competitive players for fast-paced 21-point doubles games. Feather shuttles shared.",
                        SkillLevel.COMPETITIVE, 4, 2, 20000, true);
            }

            if (gurugramPickleball != null) {
                BookingDetails b4 = createOnlineConfirmedBooking(
                        gurugramPickleball, siddharth, d3, 18, "GF-SHW104", "Evening pickleball mixer");
                createOpenGameSafe(
                        b4.getId(), siddharth.getId(),
                        "Social Pickleball Mixer & Rotations",
                        "First-timers and casual players welcome! Spare composite paddles and balls available at reception.",
                        SkillLevel.BEGINNER, 4, 2, 15000, true);
            }

            if (puneTennis != null) {
                createOnlineConfirmedBooking(
                        puneTennis, arjun, d2, 17, "GF-SHW105", "Evening singles/doubles hardcourt slot");
            }

            if (mumbaiCricket != null) {
                seedAssistedBooking(
                        tenantId, mumbaiCricket, staff.getId(),
                        BookingSource.WALK_IN, d1, 10,
                        "Vikram Desai", "+919820998877", "vikram.desai@example.in",
                        PaymentMethod.CASH, true,
                        "Regular corporate walk-in group", "pos-seed-walkin-1");
            }
            if (hyderabadBadminton != null) {
                seedAssistedBooking(
                        tenantId, hyderabadBadminton, staff.getId(),
                        BookingSource.PHONE, d1, 11,
                        "Neha Kapoor", "+919811445566", null,
                        PaymentMethod.UPI_OFFLINE, false,
                        "Phone booking — advance received via UPI, collect balance on arrival", "pos-seed-phone-1");
            }

            if (mumbaiFootball != null) {
                try {
                    CreateMaintenanceBlockRequest maint = new CreateMaintenanceBlockRequest();
                    maint.setStartTime(d2.atTime(14, 0).atZone(IST).toInstant());
                    maint.setEndTime(d2.atTime(16, 0).atZone(IST).toInstant());
                    maint.setReason("Scheduled turf infill brushing & floodlight calibration");
                    maint.setNotes("Ground crew resurfacing before weekend evening matches.");
                    maintenanceService.createMaintenanceBlock(owner.getId(), mumbaiFootball.getId(), maint);
                } catch (Exception ex) {
                    log.warn("Showcase maintenance seed warning: {}", ex.getMessage());
                }
            }
        }

        if (chennaiBasketball != null && bookingDetailsRepository.findByBookingReference("GF-SHW106").isEmpty()) {
            BookingDetails b6 = createOnlineConfirmedBooking(
                    chennaiBasketball, arjun, d4, 17, "GF-SHW106", "Weekend hoop session");
            try {
                cancellationService.cancelBooking(b6.getId(), arjun.getId(), "Schedule shifted to next weekend");
            } catch (Exception ex) {
                log.warn("Showcase cancellation seed warning: {}", ex.getMessage());
            }
        }

        // Cancelled Walk-in Cash booking -> produces REQUESTED STAFF_RECORDED refund ready for Owner payout
        if (chennaiBasketball != null && bookingDetailsRepository.findByBookingReference("GF-SHW107").isEmpty()) {
            try {
                createDirectBookingBlock(
                        chennaiBasketball, staff, "Neha Kulkarni", "+919840123456", "neha.k@example.in",
                        d4, 19, "GF-SHW107", BookingSource.WALK_IN,
                        PaymentMethod.CASH, true, "Walk-in evening court booking (Paid cash)");
                bookingDetailsRepository.findByBookingReference("GF-SHW107").ifPresent(b7 -> {
                    try {
                        cancellationService.cancelReservationByTenantActor(
                                tenantId, b7.getReservation().getId(), owner.getId(),
                                "Customer requested cash refund due to travel",
                                null);
                    } catch (Exception ex) {
                        log.warn("Showcase offline refund seed warning: {}", ex.getMessage());
                    }
                });
            } catch (Exception ex) {
                log.warn("Showcase GF-SHW107 seed warning: {}", ex.getMessage());
            }
        }

        // Today blocks on Capital Aquatics & Multi-Sport Arena (first venue alphabetically on Calendar)
        if (bookingDetailsRepository.findByBookingReference("GF-SHW201").isEmpty()) {
            Ground pool = findGroundByName("capital-aquatics-arena-delhi", "Olympic 50m Heated Lap Pool");
            Ground squash = findGroundByName("capital-aquatics-arena-delhi", "Capital Squash Championship Court");
            Ground tt = findGroundByName("capital-aquatics-arena-delhi", "Executive Table Tennis Studio");
            if (pool != null) {
                createDirectBookingBlock(pool, arjun, arjun.getFullName(), arjun.getPhone(), arjun.getEmail(),
                        today, 8, "GF-SHW201", BookingSource.CUSTOMER_APP,
                        PaymentMethod.SIMULATED_GATEWAY, true, "Morning lap training session");
                createDirectBookingBlock(pool, priya, priya.getFullName(), priya.getPhone(), priya.getEmail(),
                        today, 18, "GF-SHW202", BookingSource.CUSTOMER_APP,
                        PaymentMethod.SIMULATED_GATEWAY, true, "Evening squad swim booking");
            }
            if (squash != null) {
                createDirectMaintenanceBlock(squash, owner, today, 13, 15,
                        "Court glass wall & floor buffer servicing",
                        "Routine afternoon court maintenance.");
                createDirectBookingBlock(squash, staff, "Rohan Malhotra", "+919811223344", "rohan.m@example.in",
                        today, 19, "GF-SHW203", BookingSource.WALK_IN,
                        PaymentMethod.CASH, true, "Evening singles squash court booking");
            }
            if (tt != null) {
                createDirectBookingBlock(tt, staff, "Aditi Sharma", "+919811998877", "aditi.s@example.in",
                        today, 17, "GF-SHW204", BookingSource.PHONE,
                        PaymentMethod.UPI_OFFLINE, false, "Phone reservation — collect fee at desk");
            }
        }
    }

    private void seedGreenfieldSportsArenaData(
            UUID tenantId, User owner, User arjun, User kabir, User priya, User siddharth, User staff) {
        LocalDate today = LocalDate.now(IST);
        LocalDate d1 = today.plusDays(1);
        LocalDate d2 = today.plusDays(2);
        LocalDate d4 = today.plusDays(4);

        // Today blocks on Greenfield Indoor Racquet Club (first venue alphabetically on Calendar)
        if (bookingDetailsRepository.findByBookingReference("GF-GRF201").isEmpty()) {
            Ground court1 = findGroundByName("greenfield-racquet-club-bengaluru", "BWF Maple Court 1");
            Ground court2 = findGroundByName("greenfield-racquet-club-bengaluru", "BWF Maple Court 2");
            Ground pickleballBay = findGroundByName("greenfield-racquet-club-bengaluru", "Rooftop Pickleball Bay");

            if (court1 != null) {
                createDirectBookingBlock(court1, arjun, arjun.getFullName(), arjun.getPhone(), arjun.getEmail(),
                        today, 9, "GF-GRF201", BookingSource.CUSTOMER_APP,
                        PaymentMethod.SIMULATED_GATEWAY, true, "Morning singles rally session");
                createDirectBookingBlock(court1, staff, "Deepika Nair", "+919845112299", "deepika.n@example.in",
                        today, 18, "GF-GRF202", BookingSource.WALK_IN,
                        PaymentMethod.CASH, true, "Walk-in evening badminton doubles");
            }
            if (court2 != null) {
                createDirectMaintenanceBlock(court2, owner, today, 14, 16,
                        "Teakwood polish & court tape check",
                        "Mid-afternoon court surface maintenance.");
                createDirectBookingBlock(court2, staff, "Devansh Kapoor", "+919845334455", "devansh.k@example.in",
                        today, 20, "GF-GRF203", BookingSource.PHONE,
                        PaymentMethod.UPI_OFFLINE, false, "Phone booking — balance due on arrival");
            }
            if (pickleballBay != null) {
                createDirectBookingBlock(pickleballBay, priya, priya.getFullName(), priya.getPhone(), priya.getEmail(),
                        today, 11, "GF-GRF204", BookingSource.CUSTOMER_APP,
                        PaymentMethod.SIMULATED_GATEWAY, true, "Late-morning pickleball doubles");
                createDirectBookingBlock(pickleballBay, staff, "Meenakshi Iyer", "+919845778899", "meenakshi.i@example.in",
                        today, 19, "GF-GRF205", BookingSource.WHATSAPP,
                        PaymentMethod.CASH, true, "WhatsApp evening rooftop court booking");
            }
        }

        if (bookingDetailsRepository.findByBookingReference("GF-GRF101").isPresent()) {
            return;
        }

        Ground football = findGround("greenfield-turf-pavilion-bengaluru", "FOOTBALL");
        Ground cricket = findGround("greenfield-turf-pavilion-bengaluru", "CRICKET");
        Ground badminton = findGround("greenfield-racquet-club-bengaluru", "BADMINTON");
        Ground pickleball = findGround("greenfield-racquet-club-bengaluru", "PICKLEBALL");

        // Today's blocks so Owner Calendar opened on "Today" immediately renders Google-Calendar blocks
        if (football != null) {
            createDirectBookingBlock(
                    football, arjun, arjun.getFullName(), arjun.getPhone(), arjun.getEmail(),
                    today, 17, "GF-GRF101", BookingSource.CUSTOMER_APP,
                    PaymentMethod.SIMULATED_GATEWAY, true, "Confirmed corporate evening match");
        }
        if (cricket != null) {
            createDirectBookingBlock(
                    cricket, staff, "Vikram Malhotra", "+919845011223", "vikram.m@example.in",
                    today, 19, "GF-GRF102", BookingSource.WALK_IN,
                    PaymentMethod.CASH, true, "Walk-in evening box cricket group (Settled in cash)");
            createDirectMaintenanceBlock(
                    cricket, owner, today, 14, 16,
                    "Goalpost padding & turf brush check",
                    "Preventive afternoon turf upkeep before evening league.");
        }

        // Tomorrow (d1): Walk-in + Phone Partial + Open Game #1 + Maintenance
        if (cricket != null) {
            seedAssistedBooking(
                    tenantId, cricket, owner.getId(),
                    BookingSource.WALK_IN, d1, 9,
                    "Karan Verma", "+919845022334", "karan.v@example.in",
                    PaymentMethod.CASH, true,
                    "Morning box cricket group — paid in full at desk", "grf-seed-walkin-d1");
            try {
                CreateMaintenanceBlockRequest maint = new CreateMaintenanceBlockRequest();
                maint.setStartTime(d1.atTime(14, 0).atZone(IST).toInstant());
                maint.setEndTime(d1.atTime(16, 0).atZone(IST).toInstant());
                maint.setReason("Scheduled cage netting tightening");
                maint.setNotes("Vendor servicing perimeter safety mesh.");
                maintenanceService.createMaintenanceBlock(owner.getId(), cricket.getId(), maint);
            } catch (Exception ex) {
                log.warn("Greenfield maintenance seed warning: {}", ex.getMessage());
            }
        }
        if (badminton != null) {
            seedAssistedBooking(
                    tenantId, badminton, staff.getId(),
                    BookingSource.PHONE, d1, 11,
                    "Ananya Iyer", "+919900112233", "ananya.iyer@example.in",
                    PaymentMethod.UPI_OFFLINE, false,
                    "Phone booking — ₹500 UPI advance paid, balance due on court", "grf-seed-phone-d1");
        }
        if (football != null) {
            BookingDetails b5 = createOnlineConfirmedBooking(
                    football, arjun, d1, 18, "GF-GRF105", "Evening 7v7 floodlit friendly");
            OpenGameDetailResponse og = createOpenGameSafe(
                    b5.getId(), arjun.getId(),
                    "Greenfield 7v7 Floodlit Match",
                    "Fast-paced 7v7 match on FIFA turf. Turf studs or trainers required; bibs provided.",
                    SkillLevel.INTERMEDIATE, 14, 5, 16000, true);
            if (og != null) {
                joinSafe(og.getGame().getGameId(), kabir.getId(), 2, "Bringing 1 defender with me");
                joinSafe(og.getGame().getGameId(), priya.getId(), 1, "Midfielder joining solo");
            }
        }

        // +2d (d2): WhatsApp Unpaid + Open Game #2 (Host Approval)
        if (pickleball != null) {
            seedAssistedBookingNoPayment(
                    tenantId, pickleball, owner.getId(),
                    BookingSource.WHATSAPP, d2, 16,
                    "Karthik Subramanian", "+919880445566", null,
                    "Confirmed on WhatsApp — pay on arrival", "grf-seed-wa-d2");
        }
        if (badminton != null) {
            BookingDetails b7 = createOnlineConfirmedBooking(
                    badminton, priya, d2, 19, "GF-GRF107", "Court 1 evening doubles session");
            OpenGameDetailResponse og2 = createOpenGameSafe(
                    b7.getId(), priya.getId(),
                    "Greenfield BWF Doubles Mixer",
                    "Intermediate badminton doubles rotation. Feather shuttles shared equally.",
                    SkillLevel.INTERMEDIATE, 4, 2, 18000, false);
            if (og2 != null) {
                joinSafe(og2.getGame().getGameId(), siddharth.getId(), 1, "Playing competitive doubles since 3 yrs");
            }
        }

        // +4d (d4): Cancelled online booking -> creates live Refund record for Owner Refund Console
        if (cricket != null) {
            BookingDetails b8 = createOnlineConfirmedBooking(
                    cricket, arjun, d4, 17, "GF-GRF108", "Weekend corporate net session");
            try {
                cancellationService.cancelBooking(b8.getId(), arjun.getId(), "Team rescheduled tournament match");
            } catch (Exception ex) {
                log.warn("Greenfield cancellation seed warning: {}", ex.getMessage());
            }
        }
    }

    private void finalizeFinanceForTenant(UUID tenantId, User ownerUser) {
        try {
            financialPostingWorker.processBatch();
            if (settlementBatchRepository
                    .searchBatches(tenantId, null, PageRequest.of(0, 1))
                    .isEmpty()) {
                SettlementBatch batch = settlementBatchService.prepareBatch(
                        tenantId, "INR", null, null, null,
                        "Weekly accrual settlement batch", ownerUser);
                documentGenerationService.enqueueSettlementStatement(batch);
            }
            documentGenerationWorker.processBatch();
        } catch (Exception ex) {
            log.info("Finance finalization note for tenant {}: {}", tenantId, ex.getMessage());
        }
    }

    private User ensureShowcaseUsersAndTeam() {
        ensureUser("player@grydfynd.in", "Arjun Mehta", "Player@123", "+919820411220", "CUSTOMER");
        ensureUser("kabir@grydfynd.in", "Kabir Nair", "Player@123", "+919820411221", "CUSTOMER");
        ensureUser("priya@grydfynd.in", "Priya Kulkarni", "Player@123", "+919849055612", "CUSTOMER");
        ensureUser("siddharth@grydfynd.in", "Siddharth Rao", "Player@123", "+919822033814", "CUSTOMER");
        UUID staffId = ensureUser("staff@grydfynd.in", "Ramesh Yadav", "Staff@123", "+919819223344", "GROUND_STAFF");
        UUID managerId = ensureUser("manager@grydfynd.in", "Meera Nair", "Staff@123", "+919845077112", "VENUE_MANAGER");

        for (String tenantName : List.of("GrydFynd Showcase Arenas", "Greenfield Sports Arena")) {
            UUID tid = findTenantIdByName(tenantName);
            if (tid != null) {
                ensureMembership(tid, staffId, "GROUND_STAFF", true);
                ensureMembership(tid, managerId, "VENUE_MANAGER", true);
            }
        }

        return userRepository.findByEmailActive("demo-partner@grydfynd.in").orElse(null);
    }

    private void ensureMembership(UUID tenantId, UUID userId, String role, boolean canCollectOffline) {
        if (tenantId == null || userId == null) return;
        jdbc.update("""
                INSERT INTO tenant_memberships (id, tenant_id, user_id, role, membership_status, can_collect_offline_payments, created_at, updated_at)
                VALUES (uuid_generate_v4(), :tenantId, :userId, :role, 'ACTIVE', :canCollect, now(), now())
                ON CONFLICT (tenant_id, user_id) DO NOTHING
                """, new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("userId", userId)
                .addValue("role", role)
                .addValue("canCollect", canCollectOffline));
    }

    private UUID ensureUser(String email, String fullName, String rawPassword, String phone, String role) {
        List<Map<String, Object>> found = jdbc.queryForList(
                "SELECT id FROM users WHERE LOWER(email) = LOWER(:email)",
                new MapSqlParameterSource("email", email));
        UUID userId;
        if (found.isEmpty()) {
            userId = UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO users (id, email, full_name, password_hash, phone, email_verified, phone_verified, account_status, created_at, updated_at)
                    VALUES (:id, :email, :name, :hash, :phone, TRUE, TRUE, 'ACTIVE', now(), now())
                    """, new MapSqlParameterSource()
                    .addValue("id", userId)
                    .addValue("email", email)
                    .addValue("name", fullName)
                    .addValue("hash", passwordEncoder.encode(rawPassword))
                    .addValue("phone", phone));
        } else {
            userId = (UUID) found.get(0).get("id");
        }

        jdbc.update("""
                INSERT INTO user_global_roles (user_id, role)
                VALUES (:uid, :role)
                ON CONFLICT DO NOTHING
                """, new MapSqlParameterSource().addValue("uid", userId).addValue("role", role));
        return userId;
    }

    private UUID findTenantIdByName(String businessName) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id FROM tenants WHERE business_name = :name AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1",
                new MapSqlParameterSource("name", businessName));
        return rows.isEmpty() ? null : (UUID) rows.get(0).get("id");
    }

    private User findTenantOwnerUser(UUID tenantId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT owner_user_id FROM tenants WHERE id = :tid AND deleted_at IS NULL",
                new MapSqlParameterSource("tid", tenantId));
        if (rows.isEmpty()) return null;
        UUID uid = (UUID) rows.get(0).get("owner_user_id");
        return userRepository.findById(uid).orElse(null);
    }

    private Ground findGround(String venueSlug, String sportCode) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT g.id
                FROM grounds g
                JOIN venues v ON v.id = g.venue_id
                JOIN sports s ON s.id = g.sport_id
                WHERE v.slug = :slug
                  AND s.code = :sportCode
                  AND g.deleted_at IS NULL
                  AND v.deleted_at IS NULL
                ORDER BY g.created_at ASC
                LIMIT 1
                """, new MapSqlParameterSource().addValue("slug", venueSlug).addValue("sportCode", sportCode));
        if (rows.isEmpty()) {
            return null;
        }
        return groundRepository.findByIdActive((UUID) rows.get(0).get("id")).orElse(null);
    }

    private Ground findGroundByName(String venueSlug, String groundName) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT g.id
                FROM grounds g
                JOIN venues v ON v.id = g.venue_id
                WHERE v.slug = :slug
                  AND g.name = :groundName
                  AND g.deleted_at IS NULL
                  AND v.deleted_at IS NULL
                LIMIT 1
                """, new MapSqlParameterSource().addValue("slug", venueSlug).addValue("groundName", groundName));
        if (rows.isEmpty()) {
            return null;
        }
        return groundRepository.findByIdActive((UUID) rows.get(0).get("id")).orElse(null);
    }

    private BookingDetails createOnlineConfirmedBooking(
            Ground ground, User customer, LocalDate date, int startHour, String ref, String notes) {
        BookingDetails existing = bookingDetailsRepository.findByBookingReference(ref).orElse(null);
        if (existing != null) {
            return existing;
        }
        return txTemplate.execute(status -> {
            Instant start = date.atTime(LocalTime.of(startHour, 0)).atZone(IST).toInstant();
            Instant end = start.plusSeconds(ground.getSlotDurationMinutes() * 60L);

            BookingDetails booking = acquisitionService.acquireConfirmedReservation(
                    new ReservationAcquisitionService.ConfirmedAcquisitionParams(
                            ground,
                            start,
                            end,
                            BookingSource.CUSTOMER_APP,
                            customer,
                            customer.getFullName(),
                            customer.getPhone(),
                            customer.getEmail(),
                            customer,
                            notes,
                            null,
                            null,
                            null,
                            "seed-" + ref
                    )
            );
            booking.setBookingReference(ref);
            booking.setPaymentOutcome(BookingPaymentOutcome.CAPTURED);
            booking = bookingDetailsRepository.save(booking);

            PaymentRecord pr = new PaymentRecord();
            pr.setBooking(booking);
            pr.setTenant(booking.getTenant());
            pr.setAmountPaise(booking.getPriceSnapshotPaise());
            pr.setCurrency("INR");
            pr.setPaymentMethod(PaymentMethod.SIMULATED_GATEWAY);
            pr.setVerificationType(PaymentVerificationType.SIMULATED_DEV);
            pr.setPaymentRecordStatus(PaymentRecordStatus.RECORDED);
            pr.setGatewayName("SIMULATED_DEV");
            pr.setGatewayOrderId("order_dev_" + ref);
            pr.setGatewayPaymentId("pay_dev_" + ref);
            pr.setGatewayMethod("upi");
            pr.setCapturedAt(Instant.now());
            pr.setNotes("Online UPI checkout");
            pr.setIdempotencyKey("pay-seed-" + ref);
            pr.setCorrelationId("corr-seed-" + ref);
            pr = paymentRecordRepository.save(pr);

            financialPostingService.enqueueForCapturedPayment(pr, false);
            return booking;
        });
    }

    private void createDirectBookingBlock(
            Ground ground, User actorUser,
            String custName, String custPhone, String custEmail,
            LocalDate date, int startHour, String ref, BookingSource source,
            PaymentMethod method, boolean fullPayment, String notes) {
        if (bookingDetailsRepository.findByBookingReference(ref).isPresent()) {
            return;
        }
        txTemplate.executeWithoutResult(status -> {
            Instant start = date.atTime(LocalTime.of(startHour, 0)).atZone(IST).toInstant();
            Instant end = start.plusSeconds(ground.getSlotDurationMinutes() * 60L);

            List<PricingRule> rules = pricingRuleRepository.findAllActiveByGroundId(ground.getId());
            int pricePaise = rules.isEmpty() ? 140000 : rules.get(0).getPricePaise();

            InventoryReservation res = new InventoryReservation();
            res.setTenant(ground.getTenant());
            res.setGround(ground);
            res.setStartTime(start);
            res.setEndTime(end);
            res.setReservationType(ReservationType.BOOKING_CONFIRMED);
            res.setReservationStatus(ReservationStatus.CONFIRMED);
            res.setCreatedBy(actorUser);
            res.setNotes(notes);
            res = reservationRepository.save(res);

            BookingDetails booking = new BookingDetails();
            booking.setReservation(res);
            booking.setTenant(ground.getTenant());
            if (source == BookingSource.CUSTOMER_APP) {
                booking.setCustomer(actorUser);
            }
            booking.setCustomerName(custName);
            booking.setCustomerPhone(custPhone);
            booking.setCustomerEmail(custEmail);
            booking.setCreatedByUser(actorUser);
            booking.setBookingReference(ref);
            booking.setBookingSource(source);
            booking.setCurrency("INR");
            booking.setPriceSnapshotPaise(pricePaise);
            booking.setConfirmedAt(Instant.now());
            booking.setOperationalNotes(notes);
            booking.setPaymentOutcome(fullPayment ? BookingPaymentOutcome.CAPTURED : BookingPaymentOutcome.NONE);
            booking = bookingDetailsRepository.save(booking);
            cancellationPolicyService.capturePolicySnapshot(booking);

            if (fullPayment) {
                PaymentRecord pr = new PaymentRecord();
                pr.setBooking(booking);
                pr.setTenant(booking.getTenant());
                pr.setAmountPaise(pricePaise);
                pr.setCurrency("INR");
                pr.setPaymentMethod(method);
                if (method == PaymentMethod.SIMULATED_GATEWAY) {
                    pr.setVerificationType(PaymentVerificationType.SIMULATED_DEV);
                    pr.setGatewayName("RAZORPAY");
                    pr.setGatewayOrderId("order_dev_" + ref);
                    pr.setGatewayPaymentId("pay_dev_" + ref);
                    pr.setGatewayMethod("upi");
                    pr.setCapturedAt(Instant.now());
                } else {
                    pr.setVerificationType(PaymentVerificationType.STAFF_RECORDED);
                    pr.setRecordedByUser(actorUser);
                }
                pr.setPaymentRecordStatus(PaymentRecordStatus.RECORDED);
                pr.setNotes(notes);
                pr.setIdempotencyKey("pay-seed-" + ref);
                pr.setCorrelationId("corr-seed-" + ref);
                pr = paymentRecordRepository.save(pr);
                financialPostingService.enqueueForCapturedPayment(pr, false);
            }
        });
    }

    private void createDirectMaintenanceBlock(
            Ground ground, User owner, LocalDate date, int startHour, int endHour, String reason, String notes) {
        txTemplate.executeWithoutResult(status -> {
            Instant start = date.atTime(LocalTime.of(startHour, 0)).atZone(IST).toInstant();
            Instant end = date.atTime(LocalTime.of(endHour, 0)).atZone(IST).toInstant();
            if (!reservationRepository.findBlockingReservations(
                    ground.getId(),
                    List.of(ReservationStatus.HELD, ReservationStatus.PAYMENT_PENDING, ReservationStatus.CONFIRMED, ReservationStatus.MAINTENANCE),
                    start, end).isEmpty()) {
                return;
            }
            InventoryReservation res = new InventoryReservation();
            res.setTenant(ground.getTenant());
            res.setGround(ground);
            res.setStartTime(start);
            res.setEndTime(end);
            res.setReservationType(ReservationType.MAINTENANCE);
            res.setReservationStatus(ReservationStatus.MAINTENANCE);
            res.setCreatedBy(owner);
            res.setNotes(notes);
            res = reservationRepository.save(res);

            MaintenanceDetails md = new MaintenanceDetails();
            md.setReservation(res);
            md.setTenant(ground.getTenant());
            md.setReason(reason);
            md.setNotes(notes);
            md.setCreatedBy(owner);
            maintenanceDetailsRepository.save(md);
        });
    }

    private void seedAssistedBooking(
            UUID tenantId, Ground ground, UUID actorUserId,
            BookingSource source, LocalDate date, int startHour,
            String customerName, String customerPhone, String customerEmail,
            PaymentMethod method, boolean fullPayment,
            String notes, String idempotencyKey) {
        try {
            Instant start = date.atTime(LocalTime.of(startHour, 0)).atZone(IST).toInstant();
            Instant end = start.plusSeconds(ground.getSlotDurationMinutes() * 60L);
            CreateAssistedBookingRequest req = new CreateAssistedBookingRequest();
            req.setGroundId(ground.getId());
            req.setStartTime(start);
            req.setEndTime(end);
            req.setSource(source);
            req.setNotes(notes);

            CreateAssistedBookingRequest.CustomerInput cust = new CreateAssistedBookingRequest.CustomerInput();
            cust.setName(customerName);
            cust.setPhone(customerPhone);
            cust.setEmail(customerEmail);
            req.setCustomer(cust);

            com.grydfynd.pos.dto.BookingPriceQuoteRequest quoteReq =
                    new com.grydfynd.pos.dto.BookingPriceQuoteRequest();
            quoteReq.setGroundId(ground.getId());
            quoteReq.setStartTime(start);
            quoteReq.setEndTime(end);
            quoteReq.setSource(source);
            var quote = assistedBookingService.getQuote(tenantId, actorUserId, quoteReq);
            int payAmount = fullPayment ? quote.getTotalPricePaise() : Math.min(50000, quote.getTotalPricePaise() / 2);
            if (payAmount > 0) {
                CreateAssistedBookingRequest.InitialPaymentInput initPay =
                        new CreateAssistedBookingRequest.InitialPaymentInput();
                initPay.setMethod(method);
                initPay.setAmountPaise(payAmount);
                initPay.setExternalTransactionRef(method == PaymentMethod.UPI_OFFLINE ? "UPI408912340" : null);
                initPay.setNotes(fullPayment ? "Settled in full at desk" : "Advance deposit");
                req.setInitialPayment(initPay);
            }
            assistedBookingService.createAssistedBooking(tenantId, actorUserId, req, idempotencyKey);
        } catch (Exception ex) {
            log.warn("Showcase assisted booking seed warning ({}): {}", idempotencyKey, ex.getMessage());
        }
    }

    private void seedAssistedBookingNoPayment(
            UUID tenantId, Ground ground, UUID actorUserId,
            BookingSource source, LocalDate date, int startHour,
            String customerName, String customerPhone, String customerEmail,
            String notes, String idempotencyKey) {
        try {
            Instant start = date.atTime(LocalTime.of(startHour, 0)).atZone(IST).toInstant();
            Instant end = start.plusSeconds(ground.getSlotDurationMinutes() * 60L);
            CreateAssistedBookingRequest req = new CreateAssistedBookingRequest();
            req.setGroundId(ground.getId());
            req.setStartTime(start);
            req.setEndTime(end);
            req.setSource(source);
            req.setNotes(notes);

            CreateAssistedBookingRequest.CustomerInput cust = new CreateAssistedBookingRequest.CustomerInput();
            cust.setName(customerName);
            cust.setPhone(customerPhone);
            cust.setEmail(customerEmail);
            req.setCustomer(cust);

            assistedBookingService.createAssistedBooking(tenantId, actorUserId, req, idempotencyKey);
        } catch (Exception ex) {
            log.warn("Showcase unpaid assisted booking seed warning ({}): {}", idempotencyKey, ex.getMessage());
        }
    }

    private OpenGameDetailResponse createOpenGameSafe(
            UUID bookingId, UUID hostUserId, String title, String description,
            SkillLevel skillLevel, int totalSpots, int hostGroupSize,
            int costSharePaise, boolean autoApprove) {
        try {
            CreateOpenGameRequest req = new CreateOpenGameRequest();
            req.setBookingId(bookingId);
            req.setTitle(title);
            req.setDescription(description);
            req.setSkillLevel(skillLevel);
            req.setTotalSpots(totalSpots);
            req.setHostGroupSize(hostGroupSize);
            req.setCostSharePaise(costSharePaise);
            req.setAutoApprove(autoApprove);
            return openGameService.createOpenGame(req, hostUserId);
        } catch (Exception ex) {
            log.warn("Showcase Open Game seed warning ({}): {}", title, ex.getMessage());
            return null;
        }
    }

    private void joinSafe(UUID gameId, UUID userId, int groupSize, String note) {
        try {
            JoinOpenGameRequest req = new JoinOpenGameRequest();
            req.setGroupSize(groupSize);
            req.setNote(note);
            openGameService.joinOpenGame(gameId, req, userId);
        } catch (Exception ex) {
            log.warn("Showcase Open Game join warning: {}", ex.getMessage());
        }
    }
}
