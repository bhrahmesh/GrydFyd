package com.grydfynd;

import com.grydfynd.auth.entity.User;
import com.grydfynd.auth.enums.RoleType;
import com.grydfynd.auth.repository.UserRepository;
import com.grydfynd.booking.dto.CreateHoldRequest;
import com.grydfynd.booking.entity.BookingDetails;
import com.grydfynd.booking.enums.ActorType;
import com.grydfynd.booking.service.BookingHoldService;
import com.grydfynd.financial.commission.entity.CommissionSnapshot;
import com.grydfynd.financial.commission.enums.CommissionSnapshotStatus;
import com.grydfynd.financial.commission.repository.CommissionSnapshotRepository;
import com.grydfynd.financial.ledger.entity.AccountingBook;
import com.grydfynd.financial.ledger.entity.LedgerAccount;
import com.grydfynd.financial.ledger.entity.LedgerTransaction;
import com.grydfynd.financial.ledger.enums.EntryDirection;
import com.grydfynd.financial.ledger.enums.LedgerAccountCode;
import com.grydfynd.financial.ledger.enums.LedgerTransactionStatus;
import com.grydfynd.financial.ledger.enums.LedgerTransactionType;
import com.grydfynd.financial.ledger.repository.AccountingBookRepository;
import com.grydfynd.financial.ledger.repository.LedgerAccountRepository;
import com.grydfynd.financial.ledger.repository.LedgerEntryRepository;
import com.grydfynd.financial.ledger.repository.LedgerTransactionRepository;
import com.grydfynd.financial.ledger.service.LedgerAccountService;
import com.grydfynd.financial.ledger.service.LedgerPostingEngine;
import com.grydfynd.financial.ledger.service.TrialBalanceService;
import com.grydfynd.financial.posting.HistoricalBackfillService;
import com.grydfynd.inventory.entity.InventoryReservation;
import com.grydfynd.inventory.enums.ReservationStatus;
import com.grydfynd.inventory.repository.InventoryReservationRepository;
import com.grydfynd.payment.entity.PaymentRecord;
import com.grydfynd.payment.enums.PaymentMethod;
import com.grydfynd.payment.enums.PaymentRecordStatus;
import com.grydfynd.payment.enums.PaymentVerificationType;
import com.grydfynd.payment.repository.PaymentRecordRepository;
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
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.*;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest
@ActiveProfiles("test")
class FinancialLedgerAndTriggerIntegrityTest {

    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");

    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private PlatformTransactionManager transactionManager;
    @Autowired private UserRepository userRepository;
    @Autowired private TenantRepository tenantRepository;
    @Autowired private TenantMembershipRepository membershipRepository;
    @Autowired private SportRepository sportRepository;
    @Autowired private VenueRepository venueRepository;
    @Autowired private GroundRepository groundRepository;
    @Autowired private OperatingHoursRepository operatingHoursRepository;
    @Autowired private PricingRuleRepository pricingRuleRepository;
    @Autowired private BookingHoldService bookingHoldService;
    @Autowired private InventoryReservationRepository reservationRepository;
    @Autowired private PaymentRecordRepository paymentRecordRepository;
    @Autowired private LedgerAccountService accountService;
    @Autowired private LedgerAccountRepository accountRepository;
    @Autowired private AccountingBookRepository bookRepository;
    @Autowired private LedgerPostingEngine postingEngine;
    @Autowired private LedgerTransactionRepository txRepository;
    @Autowired private LedgerEntryRepository entryRepository;
    @Autowired private TrialBalanceService trialBalanceService;
    @Autowired private HistoricalBackfillService backfillService;
    @Autowired private CommissionSnapshotRepository commissionSnapshotRepository;

    private TransactionTemplate requiresNewTx;
    private User ownerA, ownerB, adminUser, customer;
    private Tenant tenantA, tenantB;
    private Ground groundA;
    private AccountingBook book;
    private LocalDate openDay;

    @BeforeEach
    void setUp() {
        requiresNewTx = new TransactionTemplate(transactionManager);
        requiresNewTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);

        String sfx = UUID.randomUUID().toString().substring(0, 8);
        ownerA = createUser("lt-oa-" + sfx + "@test.in", "Owner A", Set.of(RoleType.VENUE_OWNER));
        ownerB = createUser("lt-ob-" + sfx + "@test.in", "Owner B", Set.of(RoleType.VENUE_OWNER));
        adminUser = createUser("lt-adm-" + sfx + "@test.in", "Admin", Set.of(RoleType.PLATFORM_ADMIN));
        customer = createUser("lt-cust-" + sfx + "@test.in", "Player", Set.of(RoleType.CUSTOMER));

        tenantA = tenantRepository.save(new Tenant(ownerA, "Ledger Arena A " + sfx, "a@test.in", null, "Mumbai", "MH"));
        tenantB = tenantRepository.save(new Tenant(ownerB, "Ledger Arena B " + sfx, "b@test.in", null, "Pune", "MH"));
        membershipRepository.save(new TenantMembership(tenantA, ownerA, RoleType.VENUE_OWNER));
        membershipRepository.save(new TenantMembership(tenantB, ownerB, RoleType.VENUE_OWNER));

        Venue venueA = venueRepository.save(new Venue(
                tenantA, "Venue A " + sfx, "va-" + sfx, "Desc", "St 1", null, "Mumbai", "MH", "400001",
                null, null, null, null, "Asia/Kolkata"
        ));
        Sport sport = sportRepository.findByCodeIgnoreCase("FOOTBALL").orElseThrow();
        groundA = groundRepository.save(new Ground(venueA, tenantA, sport, "Court A " + sfx, null, GroundType.OUTDOOR, "Turf", 10));

        openDay = LocalDate.now(IST).plusDays(12);
        while (openDay.getDayOfWeek() == DayOfWeek.SUNDAY) openDay = openDay.plusDays(1);
        for (short dow = 1; dow <= 6; dow++) {
            operatingHoursRepository.save(new OperatingHours(venueA, null, dow, LocalTime.of(6, 0), LocalTime.of(22, 0), false));
        }
        pricingRuleRepository.save(new PricingRule(
                groundA, sport, "Base 1000", PricingRuleType.REGULAR, null, LocalTime.of(6, 0), LocalTime.of(22, 0), 100000, 0
        ));

        book = accountService.getDefaultPlatformBook();
    }

    @Test
    void databaseTriggersEnforceDoubleEntryBalanceCurrencyBookTenantAndImmutability() {
        LedgerAccount clearing = accountService.resolvePlatformAccount(book, LedgerAccountCode.GATEWAY_CLEARING, "INR");
        LedgerAccount payableA = accountService.resolveTenantAccount(book, tenantA, LedgerAccountCode.OWNER_PAYABLE, "INR");
        LedgerAccount payableB = accountService.resolveTenantAccount(book, tenantB, LedgerAccountCode.OWNER_PAYABLE, "INR");

        // 1. Unbalanced transaction rejected at COMMIT
        UUID unbalTxId = UUID.randomUUID();
        assertThatThrownBy(() -> requiresNewTx.executeWithoutResult(status -> {
            insertTx(unbalTxId, book.getId(), tenantA.getId(), "POSTED", "INR", UUID.randomUUID());
            insertEntry(unbalTxId, clearing.getId(), "DEBIT", 1000, "INR");
            insertEntry(unbalTxId, payableA.getId(), "CREDIT", 900, "INR");
        })).isInstanceOf(DataAccessException.class);

        // 2. Fewer than 2 entries rejected at COMMIT
        UUID singleTxId = UUID.randomUUID();
        assertThatThrownBy(() -> requiresNewTx.executeWithoutResult(status -> {
            insertTx(singleTxId, book.getId(), tenantA.getId(), "POSTED", "INR", UUID.randomUUID());
            insertEntry(singleTxId, clearing.getId(), "DEBIT", 1000, "INR");
        })).isInstanceOf(DataAccessException.class);

        // 3. Debit-only (all DEBIT) rejected at COMMIT
        UUID debitOnlyTxId = UUID.randomUUID();
        assertThatThrownBy(() -> requiresNewTx.executeWithoutResult(status -> {
            insertTx(debitOnlyTxId, book.getId(), tenantA.getId(), "POSTED", "INR", UUID.randomUUID());
            insertEntry(debitOnlyTxId, clearing.getId(), "DEBIT", 500, "INR");
            insertEntry(debitOnlyTxId, payableA.getId(), "DEBIT", 500, "INR");
        })).isInstanceOf(DataAccessException.class);

        // 4. Credit-only rejected at COMMIT
        UUID creditOnlyTxId = UUID.randomUUID();
        assertThatThrownBy(() -> requiresNewTx.executeWithoutResult(status -> {
            insertTx(creditOnlyTxId, book.getId(), tenantA.getId(), "POSTED", "INR", UUID.randomUUID());
            insertEntry(creditOnlyTxId, clearing.getId(), "CREDIT", 500, "INR");
            insertEntry(creditOnlyTxId, payableA.getId(), "CREDIT", 500, "INR");
        })).isInstanceOf(DataAccessException.class);

        // 5. Currency mismatch rejected immediately
        UUID currMismatchTxId = UUID.randomUUID();
        assertThatThrownBy(() -> requiresNewTx.executeWithoutResult(status -> {
            insertTx(currMismatchTxId, book.getId(), tenantA.getId(), "DRAFT", "INR", UUID.randomUUID());
            insertEntry(currMismatchTxId, clearing.getId(), "DEBIT", 500, "USD");
        })).isInstanceOf(DataAccessException.class);

        // 6. Wrong accounting book mismatch rejected immediately
        AccountingBook usdBook = requiresNewTx.execute(status -> {
            String code = "BOOK_" + UUID.randomUUID().toString().substring(0, 6);
            jdbcTemplate.update("INSERT INTO accounting_books (book_code, book_name, book_type, currency) VALUES (?, ?, 'PLATFORM', 'INR')",
                    code, "Aux Book " + code);
            return bookRepository.findByBookCode(code).orElseThrow();
        });
        assertThat(usdBook).isNotNull();
        requiresNewTx.executeWithoutResult(status -> accountRepository.insertAccountIfAbsent(
                usdBook.getId(), null, "AUX_CLR_" + UUID.randomUUID().toString().substring(0, 6),
                "Aux Clearing", "ASSET", "DEBIT", "INR"));
        UUID auxAccId = jdbcTemplate.queryForObject(
                "SELECT id FROM ledger_accounts WHERE accounting_book_id = ? LIMIT 1", UUID.class, usdBook.getId());
        UUID crossBookTxId = UUID.randomUUID();
        assertThatThrownBy(() -> requiresNewTx.executeWithoutResult(status -> {
            insertTx(crossBookTxId, book.getId(), tenantA.getId(), "DRAFT", "INR", UUID.randomUUID());
            insertEntry(crossBookTxId, auxAccId, "DEBIT", 500, "INR");
        })).isInstanceOf(DataAccessException.class);

        // 7. Cross-tenant account entry inside tenantA transaction rejected immediately
        UUID crossTenantTxId = UUID.randomUUID();
        assertThatThrownBy(() -> requiresNewTx.executeWithoutResult(status -> {
            insertTx(crossTenantTxId, book.getId(), tenantA.getId(), "DRAFT", "INR", UUID.randomUUID());
            insertEntry(crossTenantTxId, clearing.getId(), "DEBIT", 500, "INR");
            insertEntry(crossTenantTxId, payableB.getId(), "CREDIT", 500, "INR");
        })).isInstanceOf(DataAccessException.class);

        // 8. Non-positive entry amounts rejected by CHECK constraint
        UUID zeroAmtTxId = UUID.randomUUID();
        assertThatThrownBy(() -> requiresNewTx.executeWithoutResult(status -> {
            insertTx(zeroAmtTxId, book.getId(), tenantA.getId(), "DRAFT", "INR", UUID.randomUUID());
            insertEntry(zeroAmtTxId, clearing.getId(), "DEBIT", 0, "INR");
        })).isInstanceOf(DataAccessException.class);
        UUID negAmtTxId = UUID.randomUUID();
        assertThatThrownBy(() -> requiresNewTx.executeWithoutResult(status -> {
            insertTx(negAmtTxId, book.getId(), tenantA.getId(), "DRAFT", "INR", UUID.randomUUID());
            insertEntry(negAmtTxId, clearing.getId(), "DEBIT", -100, "INR");
        })).isInstanceOf(DataAccessException.class);

        // 9. Post a valid balanced transaction cleanly via engine
        UUID srcEventId = UUID.randomUUID();
        LedgerTransaction posted = postingEngine.postBalancedTransaction(new LedgerPostingEngine.PostCommand(
                book, tenantA, LedgerTransactionType.PAYMENT_CAPTURE,
                "TEST_TRIGGERS", srcEventId, "PRIMARY", 1,
                null, null, null, null, "INR", "Trigger immutability check",
                Instant.now(), adminUser, ActorType.SYSTEM, "corr-trig",
                List.of(
                        new LedgerPostingEngine.EntryLine(clearing, EntryDirection.DEBIT, 10000L, "Debit clearing"),
                        new LedgerPostingEngine.EntryLine(payableA, EntryDirection.CREDIT, 10000L, "Credit owner payable")
                )
        ));
        assertThat(posted.getStatus()).isEqualTo(LedgerTransactionStatus.POSTED);

        // 10. Updating or deleting posted ledger_entries is rejected
        assertThatThrownBy(() -> requiresNewTx.executeWithoutResult(status ->
                jdbcTemplate.update("UPDATE ledger_entries SET amount_paise = 9999 WHERE ledger_transaction_id = ?", posted.getId())
        )).isInstanceOf(DataAccessException.class);

        assertThatThrownBy(() -> requiresNewTx.executeWithoutResult(status ->
                jdbcTemplate.update("DELETE FROM ledger_entries WHERE ledger_transaction_id = ?", posted.getId())
        )).isInstanceOf(DataAccessException.class);

        // 11. Updating or deleting posted ledger_transactions is rejected
        assertThatThrownBy(() -> requiresNewTx.executeWithoutResult(status ->
                jdbcTemplate.update("UPDATE ledger_transactions SET description = 'Tampered' WHERE id = ?", posted.getId())
        )).isInstanceOf(DataAccessException.class);

        assertThatThrownBy(() -> requiresNewTx.executeWithoutResult(status ->
                jdbcTemplate.update("DELETE FROM ledger_transactions WHERE id = ?", posted.getId())
        )).isInstanceOf(DataAccessException.class);

        // 12. Inserting extra entries into already-POSTED transaction is rejected
        assertThatThrownBy(() -> requiresNewTx.executeWithoutResult(status ->
                insertEntry(posted.getId(), clearing.getId(), "DEBIT", 100, "INR")
        )).isInstanceOf(DataAccessException.class);

        // 13. Account referenced by ledger entries cannot be deleted
        assertThatThrownBy(() -> requiresNewTx.executeWithoutResult(status ->
                jdbcTemplate.update("DELETE FROM ledger_accounts WHERE id = ?", payableA.getId())
        )).isInstanceOf(DataAccessException.class);

        // 14. Reversal creates a balancing reversal transaction while preserving original POSTED rows
        LedgerTransaction reversal = postingEngine.reverseTransaction(
                posted.getId(),
                "TEST_TRIGGERS_REV",
                srcEventId,
                "REVERSAL",
                "Test reversal",
                adminUser,
                ActorType.SYSTEM,
                "corr-rev"
        );
        assertThat(reversal.getStatus()).isEqualTo(LedgerTransactionStatus.POSTED);
        assertThat(reversal.getReversalOfTransaction().getId()).isEqualTo(posted.getId());
        assertThat(entryRepository.findAllByTransactionIdWithAccount(posted.getId())).hasSize(2);
        assertThat(entryRepository.findAllByTransactionIdWithAccount(reversal.getId())).hasSize(2);

        TrialBalanceService.TrialBalanceReport tb = trialBalanceService.generateTrialBalance(tenantA.getId(), "INR", null, null);
        assertThat(tb.balanced()).isTrue();
        assertThat(tb.closingDifferencePaise()).isZero();
    }

    @Test
    void postingEngineIsIdempotentUnderConcurrentRequests() throws Exception {
        LedgerAccount clearing = accountService.resolvePlatformAccount(book, LedgerAccountCode.GATEWAY_CLEARING, "INR");
        LedgerAccount payable = accountService.resolveTenantAccount(book, tenantA, LedgerAccountCode.OWNER_PAYABLE, "INR");
        UUID sourceId = UUID.randomUUID();

        int threads = 4;
        ExecutorService exec = Executors.newFixedThreadPool(threads);
        CountDownLatch gate = new CountDownLatch(1);
        List<Future<UUID>> futures = new java.util.ArrayList<>();

        for (int i = 0; i < threads; i++) {
            futures.add(exec.submit(() -> {
                gate.await(5, TimeUnit.SECONDS);
                try {
                    return postingEngine.postBalancedTransaction(new LedgerPostingEngine.PostCommand(
                            book, tenantA, LedgerTransactionType.PAYMENT_CAPTURE,
                            "CONCURRENT_TEST", sourceId, "PRIMARY", 1,
                            null, null, null, null, "INR", "Concurrent post",
                            Instant.now(), adminUser, ActorType.SYSTEM, "corr-conc",
                            List.of(
                                    new LedgerPostingEngine.EntryLine(clearing, EntryDirection.DEBIT, 5000L, "DR"),
                                    new LedgerPostingEngine.EntryLine(payable, EntryDirection.CREDIT, 5000L, "CR")
                            )
                    )).getId();
                } catch (Exception ex) {
                    // Concurrent unique index contention is safe; reload existing
                    return txRepository.findByAccountingBookIdAndSourceEventTypeAndSourceEventIdAndPostingPurpose(
                            book.getId(), "CONCURRENT_TEST", sourceId, "PRIMARY"
                    ).map(LedgerTransaction::getId).orElse(null);
                }
            }));
        }
        gate.countDown();
        Set<UUID> txIds = new java.util.HashSet<>();
        for (Future<UUID> f : futures) {
            UUID id = f.get(15, TimeUnit.SECONDS);
            assertThat(id).isNotNull();
            txIds.add(id);
        }
        exec.shutdown();

        assertThat(txIds).hasSize(1);
    }

    @Test
    void historicalBackfillDryRunIdempotencyAndNoFabricatedCommission() {
        BookingDetails booking = createHoldFor(customer, 9);
        InventoryReservation res1 = reservationRepository.findById(booking.getReservation().getId()).orElseThrow();
        res1.setReservationStatus(ReservationStatus.CONFIRMED);
        res1.setExpiresAt(null);
        reservationRepository.saveAndFlush(res1);

        PaymentRecord histOnline = new PaymentRecord();
        histOnline.setBooking(booking);
        histOnline.setTenant(tenantA);
        histOnline.setVerificationType(PaymentVerificationType.GATEWAY_VERIFIED);
        histOnline.setPaymentMethod(PaymentMethod.CASHFREE);
        histOnline.setPaymentRecordStatus(PaymentRecordStatus.RECORDED);
        histOnline.setAmountPaise(100000);
        histOnline.setCurrency("INR");
        histOnline.setGatewayPaymentId("pay_hist_" + UUID.randomUUID().toString().substring(0, 8));
        histOnline.setCapturedAt(Instant.now().minusSeconds(86400));
        histOnline.setReceivedAt(Instant.now().minusSeconds(86400));
        histOnline = paymentRecordRepository.saveAndFlush(histOnline);

        BookingDetails offlineBooking = createHoldFor(customer, 10);
        InventoryReservation res2 = reservationRepository.findById(offlineBooking.getReservation().getId()).orElseThrow();
        res2.setReservationStatus(ReservationStatus.CONFIRMED);
        res2.setExpiresAt(null);
        reservationRepository.saveAndFlush(res2);

        PaymentRecord histOffline = new PaymentRecord();
        histOffline.setBooking(offlineBooking);
        histOffline.setTenant(tenantA);
        histOffline.setVerificationType(PaymentVerificationType.STAFF_RECORDED);
        histOffline.setPaymentMethod(PaymentMethod.CASH);
        histOffline.setPaymentRecordStatus(PaymentRecordStatus.RECORDED);
        histOffline.setAmountPaise(100000);
        histOffline.setCurrency("INR");
        histOffline.setRecordedByUser(ownerA);
        histOffline.setReceivedAt(Instant.now().minusSeconds(43200));
        histOffline = paymentRecordRepository.saveAndFlush(histOffline);

        // Dry run must NOT write snapshots or ledger transactions
        HistoricalBackfillService.BackfillReport dry = backfillService.runBackfill(true, tenantA.getId(), adminUser);
        assertThat(dry.dryRun()).isTrue();
        assertThat(dry.onlinePaymentsMatched()).isEqualTo(1);
        assertThat(dry.offlinePaymentsMatched()).isEqualTo(1);
        assertThat(commissionSnapshotRepository.findByPaymentRecordId(histOnline.getId())).isEmpty();

        // Execute backfill
        HistoricalBackfillService.BackfillReport run1 = backfillService.runBackfill(false, tenantA.getId(), adminUser);
        assertThat(run1.dryRun()).isFalse();
        assertThat(run1.newlyPostedTransactions()).isGreaterThanOrEqualTo(1);
        assertThat(run1.unclassifiedHistoricalCommissionCount()).isEqualTo(1);
        assertThat(run1.trialBalanceBalancedAfterRun()).isTrue();

        // Historical payment gets UNCLASSIFIED snapshot with 0 fabricated commission
        CommissionSnapshot snap = commissionSnapshotRepository.findByPaymentRecordId(histOnline.getId()).orElseThrow();
        assertThat(snap.getStatus()).isEqualTo(CommissionSnapshotStatus.UNCLASSIFIED);
        assertThat(snap.getCommissionAmountPaise()).isZero();

        // Second run is strictly idempotent
        HistoricalBackfillService.BackfillReport run2 = backfillService.runBackfill(false, tenantA.getId(), adminUser);
        assertThat(run2.newlyPostedTransactions()).isZero();
        assertThat(run2.trialBalanceBalancedAfterRun()).isTrue();
    }

    private void insertTx(UUID id, UUID bookId, UUID tenantId, String status, String currency, UUID srcId) {
        jdbcTemplate.update("""
                INSERT INTO ledger_transactions
                (id, accounting_book_id, tenant_id, status, transaction_type, source_event_type, source_event_id,
                 posting_purpose, posting_rule_version, currency, effective_at, actor_type)
                VALUES (?, ?, ?, ?, 'MANUAL_ADJUSTMENT', 'RAW_SQL_TEST', ?, 'PRIMARY', 1, ?, now(), 'SYSTEM')
                """, id, bookId, tenantId, status, srcId, currency);
    }

    private void insertEntry(UUID txId, UUID accId, String dir, long amt, String currency) {
        jdbcTemplate.update("""
                INSERT INTO ledger_entries
                (id, ledger_transaction_id, ledger_account_id, entry_direction, amount_paise, currency, description)
                VALUES (?, ?, ?, ?, ?, ?, 'Raw test entry')
                """, UUID.randomUUID(), txId, accId, dir, amt, currency);
    }

    private BookingDetails createHoldFor(User user, int startHourIst) {
        CreateHoldRequest req = new CreateHoldRequest();
        req.setGroundId(groundA.getId());
        req.setStartTime(openDay.atTime(startHourIst, 0).atZone(IST).toInstant());
        req.setEndTime(openDay.atTime(startHourIst + 1, 0).atZone(IST).toInstant());
        return bookingHoldService.createHold(req, user.getId(), UUID.randomUUID().toString());
    }

    private User createUser(String email, String name, Set<RoleType> roles) {
        User u = new User(email, name, "hash");
        u.getGlobalRoles().addAll(roles);
        return userRepository.save(u);
    }
}
