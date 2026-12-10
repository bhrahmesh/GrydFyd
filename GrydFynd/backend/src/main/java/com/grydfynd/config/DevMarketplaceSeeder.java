package com.grydfynd.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.sql.Time;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Idempotent development marketplace seeder (@Profile("dev") only).
 * Ensures at least 8 published multi-sport arenas covering all catalog sports,
 * multiple grounds per venue, full 7-day operating hours, and dynamic time-of-day
 * / weekend pricing rules so slot search, ground selection, and booking flows work immediately.
 */
@Component
@Profile("dev")
@Order(50)
public class DevMarketplaceSeeder implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(DevMarketplaceSeeder.class);

    private static final UUID SUPER_ARENA_ID = UUID.fromString("f6cba3c0-9b18-4741-952d-3ef80ff97b88");
    private static final UUID SUPER_ARENA_GROUND_1_ID = UUID.fromString("719c84f3-9aa1-4e62-b027-7bee2f31399b");

    private final NamedParameterJdbcTemplate jdbc;
    private final PasswordEncoder passwordEncoder;

    public DevMarketplaceSeeder(NamedParameterJdbcTemplate jdbc, PasswordEncoder passwordEncoder) {
        this.jdbc = jdbc;
        this.passwordEncoder = passwordEncoder;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        Map<String, UUID> sports = loadLookup("SELECT code, id FROM sports WHERE is_active = TRUE");
        Map<String, UUID> amenities = loadLookup("SELECT code, id FROM amenities WHERE is_active = TRUE");
        if (sports.isEmpty()) {
            return;
        }

        // 1. Ensure existing Super Arena Indiranagar has complete multi-ground & full-week pricing coverage
        enhanceSuperArenaIfPresent(sports, amenities);

        // 2. Ensure Showcase Partner Tenant & 7 additional published arenas across all sports
        UUID ownerId = ensureDemoOwnerUser();
        UUID tenantId = ensureShowcaseTenant(ownerId);

        List<ArenaSeed> arenas = List.of(
                new ArenaSeed(
                        "wankhede-box-cricket-mumbai",
                        "Wankhede Turf & Box Cricket Club",
                        "Floodlit FIFA-grade football turf, high-cage box cricket arenas, and bowling machine nets in South Mumbai.",
                        "14 Marine Drive Sports Enclave", "Mumbai", "Maharashtra", "400020",
                        new BigDecimal("18.9388000"), new BigDecimal("72.8258000"),
                        "+91 9820011223", "mumbai@grydfynd.in",
                        "/images/arena-cricket.jpg",
                        List.of("PARKING", "FLOODLIGHTS", "CHANGING_ROOMS", "DRINKING_WATER", "CAFETERIA", "FIRST_AID"),
                        List.of(
                                new GroundSeed("Championship Box Cricket A", "CRICKET", "OUTDOOR", "Shock-Absorbing Turf", 16, 60, 110000, 140000, 175000),
                                new GroundSeed("Speed Bowling Machine Nets", "CRICKET", "INDOOR", "Astro Practice Mat", 6, 45, 75000, 95000, 120000),
                                new GroundSeed("Marine 6v6 Football Turf", "FOOTBALL", "OUTDOOR", "FIFA Pro Turf", 12, 60, 120000, 150000, 190000),
                                new GroundSeed("Sand & Turf Volleyball Court", "VOLLEYBALL", "OUTDOOR", "Pro Sand Hybrid", 12, 60, 80000, 100000, 125000)
                        )
                ),
                new ArenaSeed(
                        "hitech-smash-badminton-hyderabad",
                        "Hitech Smash Badminton & TT Hub",
                        "Air-cooled BWF-certified wooden badminton courts, championship table tennis tables, and glass-back squash courts.",
                        "42 HITEC City Cyber Towers Road", "Hyderabad", "Telangana", "500081",
                        new BigDecimal("17.4435000"), new BigDecimal("78.3772000"),
                        "+91 9849022334", "hyderabad@grydfynd.in",
                        "/images/arena-badminton.jpg",
                        List.of("PARKING", "CHANGING_ROOMS", "WASHROOMS", "EQUIPMENT_RENTAL", "LOCKERS", "WIFI"),
                        List.of(
                                new GroundSeed("BWF Teakwood Court 1", "BADMINTON", "INDOOR", "Cushioned Teakwood", 4, 60, 45000, 65000, 80000),
                                new GroundSeed("BWF Synthetic Court 2", "BADMINTON", "INDOOR", "Yonex Synthetic Mat", 4, 60, 40000, 60000, 75000),
                                new GroundSeed("Pro Stag Table Tennis Bay", "TABLE_TENNIS", "INDOOR", "ITTF Wooden Floor", 4, 45, 30000, 45000, 55000),
                                new GroundSeed("Glass-Back Squash Court 1", "SQUASH", "INDOOR", "Maple Hardwood", 2, 45, 55000, 75000, 90000)
                        )
                ),
                new ArenaSeed(
                        "deccan-ace-tennis-pune",
                        "Deccan Ace Tennis & Pickleball Academy",
                        "ITF cushion acrylic hardcourts, European red clay bays, and floodlit USAPA-standard pickleball courts.",
                        "88 Prabhat Road, Deccan Gymkhana", "Pune", "Maharashtra", "411004",
                        new BigDecimal("18.5158000"), new BigDecimal("73.8355000"),
                        "+91 9822033445", "pune@grydfynd.in",
                        "/images/arena-tennis.jpg",
                        List.of("PARKING", "FLOODLIGHTS", "SHOWERS", "DRINKING_WATER", "SEATING_AREA", "EQUIPMENT_RENTAL"),
                        List.of(
                                new GroundSeed("Centre Acrylic Hardcourt", "TENNIS", "OUTDOOR", "ITF Acrylic Cushion", 4, 60, 70000, 95000, 120000),
                                new GroundSeed("Deccan Clay Court 2", "TENNIS", "OUTDOOR", "European Red Clay", 4, 60, 80000, 110000, 135000),
                                new GroundSeed("Arena Pickleball Court 1", "PICKLEBALL", "OUTDOOR", "USAPA Textured Acrylic", 4, 60, 50000, 70000, 85000)
                        )
                ),
                new ArenaSeed(
                        "marina-hoop-complex-chennai",
                        "Marina Hoop & Court Complex",
                        "FIBA hardwood basketball courts, streetball 3x3 arena, volleyball courts, and indoor badminton.",
                        "21 Besant Nagar Coastal Parkway", "Chennai", "Tamil Nadu", "600090",
                        new BigDecimal("13.0002000"), new BigDecimal("80.2667000"),
                        "+91 9840044556", "chennai@grydfynd.in",
                        "/images/arena-basketball.jpg",
                        List.of("PARKING", "FLOODLIGHTS", "CHANGING_ROOMS", "DRINKING_WATER", "FIRST_AID", "SEATING_AREA"),
                        List.of(
                                new GroundSeed("FIBA Maple Indoor Full Court", "BASKETBALL", "INDOOR", "Maple Hardwood", 10, 60, 100000, 135000, 160000),
                                new GroundSeed("3x3 Floodlit Streetball Cage", "BASKETBALL", "OUTDOOR", "Rubberized Acrylic", 6, 60, 60000, 85000, 105000),
                                new GroundSeed("Coastal Volleyball Arena", "VOLLEYBALL", "OUTDOOR", "Synthetic Turf", 12, 60, 70000, 95000, 115000),
                                new GroundSeed("Marina Badminton Court A", "BADMINTON", "INDOOR", "Synthetic Cushion", 4, 60, 45000, 65000, 75000)
                        )
                ),
                new ArenaSeed(
                        "capital-aquatics-arena-delhi",
                        "Capital Aquatics & Multi-Sport Arena",
                        "Temperature-controlled Olympic swimming lanes, championship squash courts, and air-conditioned table tennis hall.",
                        "12 Siri Fort Sports Avenue", "New Delhi", "Delhi", "110049",
                        new BigDecimal("28.5540000"), new BigDecimal("77.2185000"),
                        "+91 9811055667", "delhi@grydfynd.in",
                        "/images/arena-aquatics.jpg",
                        List.of("PARKING", "CHANGING_ROOMS", "SHOWERS", "WASHROOMS", "LOCKERS", "FIRST_AID", "CAFETERIA"),
                        List.of(
                                new GroundSeed("Olympic 50m Heated Lap Pool", "SWIMMING", "INDOOR", "Ozone-Treated Heated", 12, 60, 40000, 55000, 65000),
                                new GroundSeed("25m Training & Coaching Pool", "SWIMMING", "INDOOR", "Temperature Controlled", 8, 60, 35000, 50000, 60000),
                                new GroundSeed("Capital Squash Championship Court", "SQUASH", "INDOOR", "Sprung Beechwood", 2, 45, 60000, 80000, 95000),
                                new GroundSeed("Executive Table Tennis Studio", "TABLE_TENNIS", "INDOOR", "Vinyl Sports Floor", 4, 45, 35000, 50000, 65000)
                        )
                ),
                new ArenaSeed(
                        "cyberhub-pickleball-gurugram",
                        "CyberHub Pickleball & Football Lounge",
                        "Rooftop floodlit pickleball courts, 7v7 FIFA turf, and evening box cricket cages with cafe & lounge.",
                        "Plot 7 DLF CyberPark Phase 2", "Gurugram", "Haryana", "122002",
                        new BigDecimal("28.4950000"), new BigDecimal("77.0895000"),
                        "+91 9810066778", "gurugram@grydfynd.in",
                        "/images/arena-pickleball.jpg",
                        List.of("PARKING", "FLOODLIGHTS", "CAFETERIA", "WIFI", "SEATING_AREA", "EQUIPMENT_RENTAL"),
                        List.of(
                                new GroundSeed("Rooftop Pickleball Court 1", "PICKLEBALL", "OUTDOOR", "Pro Cushion Acrylic", 4, 60, 65000, 90000, 110000),
                                new GroundSeed("Rooftop Pickleball Court 2", "PICKLEBALL", "OUTDOOR", "Pro Cushion Acrylic", 4, 60, 65000, 90000, 110000),
                                new GroundSeed("Cyber 7v7 Football Turf", "FOOTBALL", "OUTDOOR", "FIFA Quality Pro", 14, 60, 140000, 180000, 210000),
                                new GroundSeed("After-Work Box Cricket Bay", "CRICKET", "OUTDOOR", "High-Bounce Turf", 14, 60, 120000, 160000, 185000)
                        )
                ),
                new ArenaSeed(
                        "sabarmati-champions-park-ahmedabad",
                        "Sabarmati Champions Sports Park",
                        "Premier riverside sports campus featuring cricket turfs, basketball courts, tennis hardcourts, and lap swimming.",
                        "Riverfront West, Navrangpura", "Ahmedabad", "Gujarat", "380009",
                        new BigDecimal("23.0395000"), new BigDecimal("72.5660000"),
                        "+91 9825077889", "ahmedabad@grydfynd.in",
                        "/images/arena-multisport.jpg",
                        List.of("PARKING", "FLOODLIGHTS", "CHANGING_ROOMS", "WASHROOMS", "DRINKING_WATER", "SHOWERS", "CAFETERIA"),
                        List.of(
                                new GroundSeed("Riverfront Box Cricket Pitch", "CRICKET", "OUTDOOR", "Multi-Layer Turf", 16, 60, 90000, 125000, 150000),
                                new GroundSeed("Champions Basketball Arena", "BASKETBALL", "OUTDOOR", "PU Cushion Court", 10, 60, 75000, 100000, 120000),
                                new GroundSeed("Sabarmati Tennis Hardcourt", "TENNIS", "OUTDOOR", "DecoTurf Acrylic", 4, 60, 65000, 85000, 110000),
                                new GroundSeed("Champions Lap Pool 25m", "SWIMMING", "OUTDOOR", "Filtered Fresh Pool", 10, 60, 35000, 45000, 55000)
                        )
                )
        );

        int seededCount = 0;
        for (ArenaSeed arena : arenas) {
            if (ensureArena(tenantId, arena, sports, amenities)) {
                seededCount++;
            }
        }
        seededCount += ensureCustomTenantArenas("Greenfield Sports Arena", sports, amenities);
        // Ensure every active tenant has a default generic cancellation/refund policy row
        jdbc.update("""
                INSERT INTO cancellation_policies (
                    id, tenant_id, policy_name, version,
                    tier1_min_hours, tier1_refund_bps,
                    tier2_min_hours, tier2_refund_bps,
                    tier3_refund_bps, venue_forced_refund_bps,
                    calculation_basis, allocation_strategy,
                    effective_from, created_at, updated_at
                )
                SELECT
                    uuid_generate_v4(), t.id, 'Standard Turf Refund Policy', 1,
                    48, 10000,
                    24, 5000,
                    0, 10000,
                    'COLLECTED_PERCENT', 'GATEWAY_FIRST_MOST_RECENT',
                    now(), now(), now()
                FROM tenants t
                WHERE t.deleted_at IS NULL
                  AND NOT EXISTS (
                      SELECT 1 FROM cancellation_policies cp WHERE cp.tenant_id = t.id
                  )
                """, new MapSqlParameterSource());
        log.info("DevMarketplaceSeeder completed (newArenasSeeded={}, publishedVenuesTotal={})",
                seededCount,
                jdbc.queryForObject("SELECT COUNT(*) FROM venues WHERE is_published = TRUE AND deleted_at IS NULL",
                        new MapSqlParameterSource(), Long.class));
    }

    private int ensureCustomTenantArenas(String businessName, Map<String, UUID> sports, Map<String, UUID> amenities) {
        UUID defaultOwnerId = ensureOwnerUser(
                "rohan@gmail.com", "Rohan Sharma", "Owner@123", "+919845000111");
        UUID customTenantId = ensureTenantForOwner(
                defaultOwnerId, businessName, "contact@greenfieldarena.in");

        List<ArenaSeed> greenfieldArenas = List.of(
                new ArenaSeed(
                        "greenfield-turf-pavilion-bengaluru",
                        "Greenfield Turf & Cricket Pavilion",
                        "Floodlit 7v7 FIFA football pitch, enclosed box cricket cage, and high-speed practice nets with cafe lounge.",
                        "24 Outer Ring Road, Bellandur", "Bengaluru", "Karnataka", "560103",
                        new BigDecimal("12.9279000"), new BigDecimal("77.6762000"),
                        "+91 9845011220", "bellandur@greenfieldarena.in",
                        "/images/arena-cricket.jpg",
                        List.of("PARKING", "FLOODLIGHTS", "CHANGING_ROOMS", "DRINKING_WATER", "CAFETERIA", "FIRST_AID"),
                        List.of(
                                new GroundSeed("Arena A — 7v7 Football Turf", "FOOTBALL", "OUTDOOR", "FIFA Quality Pro Turf", 14, 60, 110000, 140000, 180000),
                                new GroundSeed("Pavilion Box Cricket Cage", "CRICKET", "OUTDOOR", "Shock-Absorbing Turf", 16, 60, 100000, 130000, 165000),
                                new GroundSeed("Practice Cricket Net 1", "CRICKET", "OUTDOOR", "Astro Practice Mat", 6, 45, 60000, 75000, 90000)
                        )
                ),
                new ArenaSeed(
                        "greenfield-racquet-club-bengaluru",
                        "Greenfield Indoor Racquet Club",
                        "Air-cooled BWF teakwood badminton courts and floodlit rooftop pickleball bays in South Bengaluru.",
                        "88 HSR Layout Sector 2", "Bengaluru", "Karnataka", "560102",
                        new BigDecimal("12.9121000"), new BigDecimal("77.6446000"),
                        "+91 9845099880", "hsr@greenfieldarena.in",
                        "/images/arena-badminton.jpg",
                        List.of("PARKING", "CHANGING_ROOMS", "WASHROOMS", "EQUIPMENT_RENTAL", "LOCKERS", "WIFI"),
                        List.of(
                                new GroundSeed("BWF Maple Court 1", "BADMINTON", "INDOOR", "Cushioned Maple Hardwood", 4, 60, 45000, 60000, 75000),
                                new GroundSeed("BWF Maple Court 2", "BADMINTON", "INDOOR", "Yonex Synthetic Mat", 4, 60, 45000, 60000, 75000),
                                new GroundSeed("Rooftop Pickleball Bay", "PICKLEBALL", "OUTDOOR", "Pro Cushion Acrylic", 4, 60, 55000, 75000, 95000)
                        )
                )
        );

        int count = 0;
        for (ArenaSeed arena : greenfieldArenas) {
            if (ensureArena(customTenantId, arena, sports, amenities)) {
                count++;
            }
        }
        return count;
    }

    private void enhanceSuperArenaIfPresent(Map<String, UUID> sports, Map<String, UUID> amenities) {
        List<Map<String, Object>> found = jdbc.queryForList(
                "SELECT id, tenant_id FROM venues WHERE id = :id AND deleted_at IS NULL",
                new MapSqlParameterSource("id", SUPER_ARENA_ID));
        if (found.isEmpty()) {
            return;
        }
        UUID tenantId = (UUID) found.get(0).get("tenant_id");

        jdbc.update("""
                UPDATE venues
                SET is_published = TRUE,
                    venue_status = 'ACTIVE',
                    latitude = COALESCE(latitude, 12.9784000),
                    longitude = COALESCE(longitude, 77.6408000),
                    location = COALESCE(location, ST_SetSRID(ST_MakePoint(77.6408000, 12.9784000), 4326)::geography),
                    updated_at = now()
                WHERE id = :id
                """, new MapSqlParameterSource("id", SUPER_ARENA_ID));

        linkAmenities(SUPER_ARENA_ID, List.of("PARKING", "FLOODLIGHTS", "CHANGING_ROOMS", "WASHROOMS", "DRINKING_WATER", "FIRST_AID"), amenities);

        // Fix missing weekday evening & weekend peak pricing on existing Ground 1
        List<Map<String, Object>> g1 = jdbc.queryForList(
                "SELECT id FROM grounds WHERE id = :gid AND deleted_at IS NULL",
                new MapSqlParameterSource("gid", SUPER_ARENA_GROUND_1_ID));
        if (!g1.isEmpty()) {
            ensurePricingRule(SUPER_ARENA_GROUND_1_ID, "Evening Peak All Days", "PEAK", null, LocalTime.of(16, 0), LocalTime.of(23, 59), 150000, 5);
            ensurePricingRule(SUPER_ARENA_GROUND_1_ID, "Weekend Evening Surge", "PEAK", 6, LocalTime.of(16, 0), LocalTime.of(23, 59), 180000, 20);
            ensurePricingRule(SUPER_ARENA_GROUND_1_ID, "Weekend Evening Surge", "PEAK", 7, LocalTime.of(16, 0), LocalTime.of(23, 59), 180000, 20);
        }

        List<GroundSeed> extraGrounds = List.of(
                new GroundSeed("Court 2 - Box Cricket Arena", "CRICKET", "OUTDOOR", "High-Grip Turf", 14, 60, 110000, 145000, 175000),
                new GroundSeed("Court 3 - Indoor Badminton Pro", "BADMINTON", "INDOOR", "BWF Wooden Floor", 4, 60, 45000, 65000, 80000),
                new GroundSeed("Court 4 - Floodlit Pickleball", "PICKLEBALL", "OUTDOOR", "Acrylic Cushion", 4, 60, 55000, 75000, 90000)
        );
        for (GroundSeed gs : extraGrounds) {
            ensureGroundWithPricing(SUPER_ARENA_ID, tenantId, gs, sports);
        }
    }

    private boolean ensureArena(UUID tenantId, ArenaSeed arena, Map<String, UUID> sports, Map<String, UUID> amenities) {
        List<Map<String, Object>> existing = jdbc.queryForList(
                "SELECT id FROM venues WHERE slug = :slug AND deleted_at IS NULL",
                new MapSqlParameterSource("slug", arena.slug()));
        UUID venueId;
        boolean created = false;
        if (existing.isEmpty()) {
            venueId = UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO venues (
                        id, tenant_id, name, slug, description, address_line1, city, state, postal_code,
                        latitude, longitude, location, contact_phone, contact_email, timezone,
                        venue_status, is_published, created_at, updated_at
                    ) VALUES (
                        :id, :tenantId, :name, :slug, :desc, :addr, :city, :state, :postal,
                        :lat, :lng, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography,
                        :phone, :email, 'Asia/Kolkata', 'ACTIVE', TRUE, now(), now()
                    )
                    """, new MapSqlParameterSource()
                    .addValue("id", venueId)
                    .addValue("tenantId", tenantId)
                    .addValue("name", arena.name())
                    .addValue("slug", arena.slug())
                    .addValue("desc", arena.description())
                    .addValue("addr", arena.addressLine1())
                    .addValue("city", arena.city())
                    .addValue("state", arena.state())
                    .addValue("postal", arena.postalCode())
                    .addValue("lat", arena.lat())
                    .addValue("lng", arena.lng())
                    .addValue("phone", arena.phone())
                    .addValue("email", arena.email()));
            created = true;
        } else {
            venueId = (UUID) existing.get(0).get("id");
        }

        // Cover image
        jdbc.update("""
                INSERT INTO venue_images (id, venue_id, image_url, alt_text, is_cover, sort_order, created_at)
                SELECT uuid_generate_v4(), :venueId, :url, :alt, TRUE, 0, now()
                WHERE NOT EXISTS (SELECT 1 FROM venue_images WHERE venue_id = :venueId AND is_cover = TRUE)
                """, new MapSqlParameterSource()
                .addValue("venueId", venueId)
                .addValue("url", arena.coverImageUrl())
                .addValue("alt", arena.name()));

        // Amenities
        linkAmenities(venueId, arena.amenityCodes(), amenities);

        // 7-day Operating Hours (06:00 - 23:00)
        for (int dow = 1; dow <= 7; dow++) {
            jdbc.update("""
                    INSERT INTO operating_hours (id, venue_id, ground_id, day_of_week, open_time, close_time, is_closed, created_at, updated_at)
                    SELECT uuid_generate_v4(), :venueId, NULL, :dow, :openTime, :closeTime, FALSE, now(), now()
                    WHERE NOT EXISTS (
                        SELECT 1 FROM operating_hours WHERE venue_id = :venueId AND ground_id IS NULL AND day_of_week = :dow
                    )
                    """, new MapSqlParameterSource()
                    .addValue("venueId", venueId)
                    .addValue("dow", dow)
                    .addValue("openTime", Time.valueOf(LocalTime.of(6, 0)))
                    .addValue("closeTime", Time.valueOf(LocalTime.of(23, 0))));
        }

        // Grounds + Pricing
        for (GroundSeed g : arena.grounds()) {
            ensureGroundWithPricing(venueId, tenantId, g, sports);
        }
        return created;
    }

    private void ensureGroundWithPricing(UUID venueId, UUID tenantId, GroundSeed gs, Map<String, UUID> sports) {
        UUID sportId = sports.get(gs.sportCode());
        if (sportId == null) {
            return;
        }
        List<Map<String, Object>> existing = jdbc.queryForList(
                "SELECT id FROM grounds WHERE venue_id = :venueId AND name = :name",
                new MapSqlParameterSource().addValue("venueId", venueId).addValue("name", gs.name()));
        UUID groundId;
        if (existing.isEmpty()) {
            groundId = UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO grounds (
                        id, venue_id, tenant_id, sport_id, name, ground_type, surface_type,
                        capacity, ground_status, slot_duration_minutes, created_at, updated_at
                    ) VALUES (
                        :id, :venueId, :tenantId, :sportId, :name, :groundType, :surfaceType,
                        :capacity, 'ACTIVE', :slotMins, now(), now()
                    )
                    """, new MapSqlParameterSource()
                    .addValue("id", groundId)
                    .addValue("venueId", venueId)
                    .addValue("tenantId", tenantId)
                    .addValue("sportId", sportId)
                    .addValue("name", gs.name())
                    .addValue("groundType", gs.groundType())
                    .addValue("surfaceType", gs.surfaceType())
                    .addValue("capacity", gs.capacity())
                    .addValue("slotMins", gs.slotDurationMinutes()));
        } else {
            groundId = (UUID) existing.get(0).get("id");
        }

        ensurePricingRule(groundId, "Morning Saver", "OFF_PEAK", null, LocalTime.of(6, 0), LocalTime.of(11, 0), gs.morningPaise(), 0);
        ensurePricingRule(groundId, "Daytime Standard", "REGULAR", null, LocalTime.of(11, 0), LocalTime.of(17, 0), gs.regularPaise(), 5);
        ensurePricingRule(groundId, "Evening Floodlit Peak", "PEAK", null, LocalTime.of(17, 0), LocalTime.of(23, 59), gs.eveningPaise(), 10);
        ensurePricingRule(groundId, "Weekend Peak Evening", "PEAK", 6, LocalTime.of(17, 0), LocalTime.of(23, 59), (int) Math.round(gs.eveningPaise() * 1.15), 20);
        ensurePricingRule(groundId, "Weekend Peak Evening", "PEAK", 7, LocalTime.of(17, 0), LocalTime.of(23, 59), (int) Math.round(gs.eveningPaise() * 1.15), 20);
    }

    private void ensurePricingRule(
            UUID groundId, String ruleName, String ruleType, Integer dayOfWeek,
            LocalTime startTime, LocalTime endTime, int pricePaise, int priority) {
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("groundId", groundId)
                .addValue("ruleName", ruleName)
                .addValue("ruleType", ruleType)
                .addValue("dow", dayOfWeek)
                .addValue("startTime", Time.valueOf(startTime))
                .addValue("endTime", Time.valueOf(endTime))
                .addValue("pricePaise", pricePaise)
                .addValue("priority", priority);

        String checkSql = dayOfWeek == null
                ? "SELECT COUNT(*) FROM pricing_rules WHERE ground_id = :groundId AND rule_name = :ruleName AND day_of_week IS NULL"
                : "SELECT COUNT(*) FROM pricing_rules WHERE ground_id = :groundId AND rule_name = :ruleName AND day_of_week = :dow";
        Long cnt = jdbc.queryForObject(checkSql, params, Long.class);
        if (cnt != null && cnt == 0L) {
            jdbc.update("""
                    INSERT INTO pricing_rules (
                        id, ground_id, rule_name, rule_type, day_of_week, start_time, end_time,
                        price_paise, priority, is_active, created_at, updated_at
                    ) VALUES (
                        uuid_generate_v4(), :groundId, :ruleName, :ruleType, :dow, :startTime, :endTime,
                        :pricePaise, :priority, TRUE, now(), now()
                    )
                    """, params);
        }
    }

    private void linkAmenities(UUID venueId, List<String> codes, Map<String, UUID> amenities) {
        for (String code : codes) {
            UUID aid = amenities.get(code);
            if (aid != null) {
                jdbc.update("""
                        INSERT INTO venue_amenities (venue_id, amenity_id, created_at)
                        VALUES (:venueId, :amenityId, now())
                        ON CONFLICT (venue_id, amenity_id) DO NOTHING
                        """, new MapSqlParameterSource().addValue("venueId", venueId).addValue("amenityId", aid));
            }
        }
    }

    private UUID ensureDemoOwnerUser() {
        return ensureOwnerUser(
                "demo-partner@grydfynd.in", "GrydFynd Partner Demo", "DemoPass@123", "+919845000222");
    }

    private UUID ensureOwnerUser(String email, String fullName, String rawPassword, String phone) {
        List<Map<String, Object>> users = jdbc.queryForList(
                "SELECT id FROM users WHERE lower(email) = lower(:email) AND deleted_at IS NULL",
                new MapSqlParameterSource("email", email));
        UUID userId;
        if (users.isEmpty()) {
            userId = UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO users (id, email, full_name, password_hash, phone, email_verified, phone_verified, account_status, created_at, updated_at)
                    VALUES (:id, :email, :fullName, :hash, :phone, TRUE, TRUE, 'ACTIVE', now(), now())
                    """, new MapSqlParameterSource()
                    .addValue("id", userId)
                    .addValue("email", email)
                    .addValue("fullName", fullName)
                    .addValue("hash", passwordEncoder.encode(rawPassword))
                    .addValue("phone", phone));
        } else {
            userId = (UUID) users.get(0).get("id");
        }
        jdbc.update("""
                INSERT INTO user_global_roles (user_id, role)
                VALUES (:userId, 'VENUE_OWNER')
                ON CONFLICT DO NOTHING
                """, new MapSqlParameterSource("userId", userId));
        return userId;
    }

    private UUID ensureShowcaseTenant(UUID ownerId) {
        return ensureTenantForOwner(ownerId, "GrydFynd Showcase Arenas", "partners@grydfynd.in");
    }

    private UUID ensureTenantForOwner(UUID ownerId, String businessName, String businessEmail) {
        List<Map<String, Object>> existing = jdbc.queryForList(
                "SELECT id, owner_user_id FROM tenants WHERE business_name = :name AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1",
                new MapSqlParameterSource("name", businessName));
        UUID tenantId;
        UUID resolvedOwnerId = ownerId;
        if (existing.isEmpty()) {
            tenantId = UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO tenants (id, owner_user_id, business_name, business_email, city, state, tenant_status, created_at, updated_at)
                    VALUES (:id, :ownerId, :name, :bizEmail, 'Bengaluru', 'Karnataka', 'ACTIVE', now(), now())
                    """, new MapSqlParameterSource()
                    .addValue("id", tenantId)
                    .addValue("ownerId", ownerId)
                    .addValue("name", businessName)
                    .addValue("bizEmail", businessEmail));
        } else {
            tenantId = (UUID) existing.get(0).get("id");
            resolvedOwnerId = (UUID) existing.get(0).get("owner_user_id");
        }

        jdbc.update("""
                INSERT INTO tenant_memberships (id, tenant_id, user_id, role, membership_status, can_collect_offline_payments, created_at, updated_at)
                VALUES (uuid_generate_v4(), :tenantId, :ownerId, 'VENUE_OWNER', 'ACTIVE', TRUE, now(), now())
                ON CONFLICT (tenant_id, user_id) DO NOTHING
                """, new MapSqlParameterSource().addValue("tenantId", tenantId).addValue("ownerId", resolvedOwnerId));

        jdbc.update("""
                INSERT INTO tenant_billing_configs (id, tenant_id, created_at, updated_at)
                SELECT uuid_generate_v4(), :tenantId, now(), now()
                WHERE NOT EXISTS (SELECT 1 FROM tenant_billing_configs WHERE tenant_id = :tenantId)
                """, new MapSqlParameterSource("tenantId", tenantId));

        jdbc.update("""
                INSERT INTO cancellation_policies (id, tenant_id, created_at, updated_at)
                SELECT uuid_generate_v4(), :tenantId, now(), now()
                WHERE NOT EXISTS (SELECT 1 FROM cancellation_policies WHERE tenant_id = :tenantId)
                """, new MapSqlParameterSource("tenantId", tenantId));

        return tenantId;
    }

    private Map<String, UUID> loadLookup(String sql) {
        Map<String, UUID> map = new java.util.HashMap<>();
        for (Map<String, Object> row : jdbc.queryForList(sql, new MapSqlParameterSource())) {
            map.put(String.valueOf(row.get("code")), (UUID) row.get("id"));
        }
        return map;
    }

    private record ArenaSeed(
            String slug,
            String name,
            String description,
            String addressLine1,
            String city,
            String state,
            String postalCode,
            BigDecimal lat,
            BigDecimal lng,
            String phone,
            String email,
            String coverImageUrl,
            List<String> amenityCodes,
            List<GroundSeed> grounds
    ) {}

    private record GroundSeed(
            String name,
            String sportCode,
            String groundType,
            String surfaceType,
            int capacity,
            int slotDurationMinutes,
            int morningPaise,
            int regularPaise,
            int eveningPaise
    ) {}
}
