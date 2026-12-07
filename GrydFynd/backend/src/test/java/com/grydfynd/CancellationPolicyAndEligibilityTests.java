package com.grydfynd;

import com.grydfynd.auth.entity.User;
import com.grydfynd.auth.enums.RoleType;
import com.grydfynd.auth.repository.UserRepository;
import com.grydfynd.auth.security.JwtService;
import com.grydfynd.booking.dto.CreateHoldRequest;
import com.grydfynd.booking.entity.BookingDetails;
import com.grydfynd.booking.enums.CancellationReasonCode;
import com.grydfynd.booking.repository.BookingDetailsRepository;
import com.grydfynd.booking.service.BookingHoldService;
import com.grydfynd.booking.service.CancellationPolicyService;
import com.grydfynd.payment.entity.PaymentRecord;
import com.grydfynd.payment.enums.*;
import com.grydfynd.payment.repository.BookingCancellationPolicySnapshotRepository;
import com.grydfynd.payment.repository.PaymentRecordRepository;
import com.grydfynd.payment.service.RefundEligibilityService;
import com.grydfynd.tenant.entity.Tenant;
import com.grydfynd.tenant.entity.TenantMembership;
import com.grydfynd.tenant.repository.TenantMembershipRepository;
import com.grydfynd.tenant.repository.TenantRepository;
import com.grydfynd.venue.entity.*;
import com.grydfynd.venue.enums.GroundType;
import com.grydfynd.venue.enums.PricingRuleType;
import com.grydfynd.venue.repository.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.time.*;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class CancellationPolicyAndEligibilityTests {

    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");

    @Autowired private MockMvc mockMvc;
    @Autowired private JwtService jwtService;
    @Autowired private UserRepository userRepository;
    @Autowired private TenantRepository tenantRepository;
    @Autowired private TenantMembershipRepository membershipRepository;
    @Autowired private SportRepository sportRepository;
    @Autowired private VenueRepository venueRepository;
    @Autowired private GroundRepository groundRepository;
    @Autowired private OperatingHoursRepository operatingHoursRepository;
    @Autowired private PricingRuleRepository pricingRuleRepository;
    @Autowired private BookingHoldService bookingHoldService;
    @Autowired private BookingDetailsRepository bookingDetailsRepository;
    @Autowired private PaymentRecordRepository paymentRecordRepository;
    @Autowired private BookingCancellationPolicySnapshotRepository snapshotRepository;
    @Autowired private CancellationPolicyService policyService;
    @Autowired private RefundEligibilityService eligibilityService;

    private User owner;
    private User customer;
    private Tenant tenant;
    private Ground ground;
    private String tokOwner;
    private LocalDate openDay;

    @BeforeEach
    void setUp() {
        String sfx = UUID.randomUUID().toString().substring(0, 8);
        owner = createUser("policy-owner-" + sfx + "@test.com", "Policy Owner", Set.of(RoleType.VENUE_OWNER));
        customer = createUser("policy-cust-" + sfx + "@test.com", "Policy Cust", Set.of(RoleType.CUSTOMER));

        tenant = tenantRepository.save(new Tenant(owner, "Policy Turf " + sfx, "p@" + sfx + ".com", "9999999999", "Pune", "MH"));
        membershipRepository.save(new TenantMembership(tenant, owner, RoleType.VENUE_OWNER));
        tokOwner = jwtService.generateAccessToken(owner);

        Sport football = sportRepository.findByCodeIgnoreCase("FOOTBALL").orElseThrow();
        Venue venue = venueRepository.save(new Venue(
                tenant, "Policy Venue " + sfx, "pol-" + sfx, "Desc",
                "Street 1", null, "Pune", "Maharashtra", "411001",
                null, null, null, null, "Asia/Kolkata"
        ));
        ground = groundRepository.save(new Ground(venue, tenant, football, "Ground P " + sfx, null, GroundType.OUTDOOR, "FIFA Turf", 10));

        openDay = LocalDate.now(IST).plusDays(5);
        while (openDay.getDayOfWeek() == DayOfWeek.SUNDAY) {
            openDay = openDay.plusDays(1);
        }
        for (short dow = 1; dow <= 6; dow++) {
            operatingHoursRepository.save(new OperatingHours(venue, null, dow, LocalTime.of(6, 0), LocalTime.of(22, 0), false));
        }

        pricingRuleRepository.save(new PricingRule(
                ground, football, "Odd Paise Rule", PricingRuleType.REGULAR, null,
                LocalTime.of(6, 0), LocalTime.of(22, 0), 100001, 0
        ));
    }

    @Test
    void exactTimeBoundaries_tiers_rounding_and_allocationStrategies() {
        Instant startTime = openDay.atTime(10, 0).atZone(IST).toInstant();
        BookingDetails booking = createHoldFor(customer, 10);
        booking = bookingDetailsRepository.findByIdWithFullDetails(booking.getId()).orElseThrow();

        // Snapshot was automatically persisted at hold acquisition
        assertThat(snapshotRepository.findByBookingId(booking.getId())).isPresent();

        // Mixed payments: Cash 30000 paise (earlier) + Cashfree 70001 paise (more recent) = 100001 paise
        PaymentRecord offline = new PaymentRecord();
        offline.setBooking(booking);
        offline.setTenant(tenant);
        offline.setAmountPaise(30000);
        offline.setCurrency("INR");
        offline.setPaymentMethod(PaymentMethod.CASH);
        offline.setVerificationType(PaymentVerificationType.STAFF_RECORDED);
        offline.setReceivedAt(Instant.now().minusSeconds(120));
        offline = paymentRecordRepository.save(offline);

        PaymentRecord gw = new PaymentRecord();
        gw.setBooking(booking);
        gw.setTenant(tenant);
        gw.setAmountPaise(70001);
        gw.setCurrency("INR");
        gw.setPaymentMethod(PaymentMethod.CASHFREE);
        gw.setVerificationType(PaymentVerificationType.GATEWAY_VERIFIED);
        gw.setGatewayName("CASHFREE");
        gw.setGatewayPaymentId("pay_gw_" + UUID.randomUUID().toString().substring(0, 6));
        gw.setReceivedAt(Instant.now().minusSeconds(10));
        gw = paymentRecordRepository.save(gw);

        // Exactly 48h00m00s -> 10000 bps (100% = 100001)
        var t48 = eligibilityService.evaluateCancellationEligibility(
                booking, true, CancellationReasonCode.CUSTOMER_REQUESTED, startTime.minusSeconds(48 * 3600L));
        assertThat(t48.allowed()).isTrue();
        assertThat(t48.matchedRefundBps()).isEqualTo(10000);
        assertThat(t48.calculatedRefundPaise()).isEqualTo(100001);
        assertThat(t48.cancellationChargePaise()).isEqualTo(0);

        // 47h59m59s -> 5000 bps: floor(100001 * 5000 / 10000) = 50000, charge = 50001
        var t47 = eligibilityService.evaluateCancellationEligibility(
                booking, true, CancellationReasonCode.CUSTOMER_REQUESTED, startTime.minusSeconds(48 * 3600L - 1));
        assertThat(t47.allowed()).isTrue();
        assertThat(t47.matchedRefundBps()).isEqualTo(5000);
        assertThat(t47.calculatedRefundPaise()).isEqualTo(50000);
        assertThat(t47.cancellationChargePaise()).isEqualTo(50001);
        assertThat(t47.allocations()).hasSize(1);
        assertThat(t47.allocations().get(0).paymentRecordId()).isEqualTo(gw.getId());
        assertThat(t47.allocations().get(0).allocatedRefundPaise()).isEqualTo(50000);

        // Exactly 24h00m00s -> 5000 bps
        var t24 = eligibilityService.evaluateCancellationEligibility(
                booking, true, CancellationReasonCode.CUSTOMER_REQUESTED, startTime.minusSeconds(24 * 3600L));
        assertThat(t24.matchedRefundBps()).isEqualTo(5000);

        // 23h59m59s -> 0 bps
        var t23 = eligibilityService.evaluateCancellationEligibility(
                booking, true, CancellationReasonCode.CUSTOMER_REQUESTED, startTime.minusSeconds(24 * 3600L - 1));
        assertThat(t23.allowed()).isTrue();
        assertThat(t23.matchedRefundBps()).isEqualTo(0);
        assertThat(t23.calculatedRefundPaise()).isEqualTo(0);
        assertThat(t23.cancellationChargePaise()).isEqualTo(100001);

        // At/after start_time -> customer disallowed, venue forced allowed at 100%
        var atStartCust = eligibilityService.evaluateCancellationEligibility(
                booking, true, CancellationReasonCode.CUSTOMER_REQUESTED, startTime);
        assertThat(atStartCust.allowed()).isFalse();

        var venueForced = eligibilityService.evaluateCancellationEligibility(
                booking, false, CancellationReasonCode.FORCE_MAJEURE, startTime.minusSeconds(3600));
        assertThat(venueForced.allowed()).isTrue();
        assertThat(venueForced.matchedRefundBps()).isEqualTo(10000);
        assertThat(venueForced.calculatedRefundPaise()).isEqualTo(100001);

        // Proportional allocation check (sum == target exactly)
        var candidates = List.of(
                new RefundEligibilityService.PaymentAllocationLine(
                        offline.getId(), PaymentMethod.CASH, PaymentVerificationType.STAFF_RECORDED,
                        30000, 30000, 0, 30000, 0, offline.getReceivedAt(), null, null),
                new RefundEligibilityService.PaymentAllocationLine(
                        gw.getId(), PaymentMethod.CASHFREE, PaymentVerificationType.GATEWAY_VERIFIED,
                        70001, 70001, 0, 70001, 0, gw.getReceivedAt(), "CASHFREE", "pay_1")
        );
        var proportional = eligibilityService.allocateAmount(candidates, 50000, RefundAllocationStrategy.PROPORTIONAL);
        int propSum = proportional.stream().mapToInt(RefundEligibilityService.PaymentAllocationLine::allocatedRefundPaise).sum();
        assertThat(propSum).isEqualTo(50000);
        assertThat(proportional).hasSize(2);
    }

    @Test
    void policyEdit_doesNotRetroactivelyMutateExistingBookingSnapshot() throws Exception {
        BookingDetails oldBooking = createHoldFor(customer, 14);
        oldBooking = bookingDetailsRepository.findByIdWithFullDetails(oldBooking.getId()).orElseThrow();

        mockMvc.perform(put("/api/v1/tenants/" + tenant.getId() + "/cancellation-policy")
                        .header("Authorization", "Bearer " + tokOwner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "policyName": "Strict Peak Policy",
                                  "tier1MinHours": 48,
                                  "tier1RefundBps": 8000,
                                  "tier2MinHours": 24,
                                  "tier2RefundBps": 1000,
                                  "tier3RefundBps": 0,
                                  "venueForcedRefundBps": 10000,
                                  "calculationBasis": "BOOKING_VALUE_FEE",
                                  "allocationStrategy": "PROPORTIONAL"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(1))
                .andExpect(jsonPath("$.tier2RefundBps").value(1000));

        BookingDetails newBooking = createHoldFor(customer, 16);
        newBooking = bookingDetailsRepository.findByIdWithFullDetails(newBooking.getId()).orElseThrow();

        var oldPolicy = policyService.resolveEffectivePolicy(oldBooking);
        var newPolicy = policyService.resolveEffectivePolicy(newBooking);

        assertThat(oldPolicy.tier2RefundBps()).isEqualTo(5000);
        assertThat(oldPolicy.calculationBasis()).isEqualTo(CancellationCalculationBasis.COLLECTED_PERCENT);
        assertThat(newPolicy.tier2RefundBps()).isEqualTo(1000);
        assertThat(newPolicy.calculationBasis()).isEqualTo(CancellationCalculationBasis.BOOKING_VALUE_FEE);

        snapshotRepository.deleteById(oldPolicy.snapshotId());
        var legacyResolved = policyService.resolveEffectivePolicy(oldBooking);
        assertThat(legacyResolved.legacyFallback()).isTrue();
        assertThat(legacyResolved.tier1RefundBps()).isEqualTo(10000);
    }

    private BookingDetails createHoldFor(User user, int startHourIst) {
        CreateHoldRequest req = new CreateHoldRequest();
        req.setGroundId(ground.getId());
        req.setStartTime(ZonedDateTime.of(openDay, LocalTime.of(startHourIst, 0), IST).toInstant());
        req.setEndTime(ZonedDateTime.of(openDay, LocalTime.of(startHourIst + 1, 0), IST).toInstant());
        return bookingHoldService.createHold(req, user.getId(), UUID.randomUUID().toString());
    }

    private User createUser(String email, String name, Set<RoleType> roles) {
        User u = new User(email, name, "hash");
        u.getGlobalRoles().addAll(roles);
        return userRepository.save(u);
    }
}
