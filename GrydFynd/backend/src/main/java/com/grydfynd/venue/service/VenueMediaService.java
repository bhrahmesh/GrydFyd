package com.grydfynd.venue.service;

import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.*;

/**
 * Resolves and persists sport-appropriate cover and gallery photography for venues
 * so newly listed owner venues render visually alongside established marketplace arenas.
 */
@Service
public class VenueMediaService {

    private static final String DEFAULT_MULTISPORT_IMAGE = "/images/arena-multisport.jpg";

    private static final Map<String, String> SPORT_IMAGE_MAP = Map.of(
            "FOOTBALL", "/images/arena-football.jpg",
            "CRICKET", "/images/arena-cricket.jpg",
            "BADMINTON", "/images/arena-badminton.jpg",
            "TABLE_TENNIS", "/images/arena-badminton.jpg",
            "SQUASH", "/images/arena-badminton.jpg",
            "BASKETBALL", "/images/arena-basketball.jpg",
            "TENNIS", "/images/arena-tennis.jpg",
            "PICKLEBALL", "/images/arena-pickleball.jpg",
            "SWIMMING", "/images/arena-aquatics.jpg",
            "VOLLEYBALL", DEFAULT_MULTISPORT_IMAGE
    );

    private final NamedParameterJdbcTemplate jdbc;

    public VenueMediaService(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * Picks the best matching arena photograph from configured sport codes,
     * falling back to venue name/description keywords when no grounds exist yet.
     */
    public String resolveCoverImageUrl(String venueName, String description, Collection<String> sportCodes) {
        if (sportCodes != null && !sportCodes.isEmpty()) {
            Set<String> mappedImages = new LinkedHashSet<>();
            for (String code : sportCodes) {
                if (code == null || code.isBlank()) continue;
                String normalized = code.trim().toUpperCase(Locale.ROOT);
                mappedImages.add(SPORT_IMAGE_MAP.getOrDefault(normalized, DEFAULT_MULTISPORT_IMAGE));
            }
            if (mappedImages.size() == 1) {
                return mappedImages.iterator().next();
            }
            if (mappedImages.size() > 1) {
                return DEFAULT_MULTISPORT_IMAGE;
            }
        }

        String text = ((venueName != null ? venueName : "") + " " + (description != null ? description : ""))
                .toLowerCase(Locale.ROOT);
        if (containsAny(text, "swim", "aquatic", "pool")) {
            return "/images/arena-aquatics.jpg";
        }
        if (containsAny(text, "badminton", "shuttle", "racquet", "smash", "squash", "table tennis")) {
            return "/images/arena-badminton.jpg";
        }
        if (containsAny(text, "pickle")) {
            return "/images/arena-pickleball.jpg";
        }
        if (containsAny(text, "tennis", "clay")) {
            return "/images/arena-tennis.jpg";
        }
        if (containsAny(text, "basket", "hoop", "streetball")) {
            return "/images/arena-basketball.jpg";
        }
        if (containsAny(text, "football", "soccer", "futsal")) {
            return "/images/arena-football.jpg";
        }
        if (containsAny(text, "cricket", "nets", "pitch", "pavilion", "wankhede")) {
            return "/images/arena-cricket.jpg";
        }
        return DEFAULT_MULTISPORT_IMAGE;
    }

    /**
     * Ensures a venue has a cover image row in venue_images and sport gallery rows when applicable.
     * Custom external/uploaded image URLs are never overwritten.
     */
    public String ensureVenueCoverImage(UUID venueId, String venueName, String description, List<String> sportCodes) {
        String resolvedUrl = resolveCoverImageUrl(venueName, description, sportCodes);

        List<Map<String, Object>> existingCovers = jdbc.queryForList(
                "SELECT id, image_url FROM venue_images WHERE venue_id = :venueId AND is_cover = TRUE LIMIT 1",
                new MapSqlParameterSource("venueId", venueId));

        if (existingCovers.isEmpty()) {
            jdbc.update("""
                    INSERT INTO venue_images (id, venue_id, image_url, alt_text, is_cover, sort_order, created_at)
                    VALUES (uuid_generate_v4(), :venueId, :url, :alt, TRUE, 0, now())
                    """, new MapSqlParameterSource()
                    .addValue("venueId", venueId)
                    .addValue("url", resolvedUrl)
                    .addValue("alt", safeAltText(venueName)));
        } else {
            UUID coverId = (UUID) existingCovers.get(0).get("id");
            String currentUrl = Objects.toString(existingCovers.get(0).get("image_url"), "");
            boolean isAutoAssignedAsset = currentUrl.startsWith("/images/");
            if (isAutoAssignedAsset && sportCodes != null && !sportCodes.isEmpty() && !resolvedUrl.equals(currentUrl)) {
                jdbc.update("""
                        UPDATE venue_images
                        SET image_url = :url, alt_text = :alt
                        WHERE id = :id
                        """, new MapSqlParameterSource()
                        .addValue("id", coverId)
                        .addValue("url", resolvedUrl)
                        .addValue("alt", safeAltText(venueName)));
            } else if (!currentUrl.isBlank()) {
                resolvedUrl = currentUrl;
            }
        }

        if (sportCodes != null && !sportCodes.isEmpty()) {
            Set<String> galleryUrls = new LinkedHashSet<>();
            for (String code : sportCodes) {
                if (code == null || code.isBlank()) continue;
                String candidate = SPORT_IMAGE_MAP.getOrDefault(code.trim().toUpperCase(Locale.ROOT), DEFAULT_MULTISPORT_IMAGE);
                if (!candidate.equals(resolvedUrl)) {
                    galleryUrls.add(candidate);
                }
            }
            int order = 1;
            for (String galleryUrl : galleryUrls) {
                jdbc.update("""
                        INSERT INTO venue_images (id, venue_id, image_url, alt_text, is_cover, sort_order, created_at)
                        SELECT uuid_generate_v4(), :venueId, :url, :alt, FALSE, :sortOrder, now()
                        WHERE NOT EXISTS (
                            SELECT 1 FROM venue_images WHERE venue_id = :venueId AND image_url = :url
                        )
                        """, new MapSqlParameterSource()
                        .addValue("venueId", venueId)
                        .addValue("url", galleryUrl)
                        .addValue("alt", safeAltText(venueName))
                        .addValue("sortOrder", order++));
            }
        }

        return resolvedUrl;
    }

    public String findCoverImageUrl(UUID venueId) {
        List<String> urls = jdbc.query(
                "SELECT image_url FROM venue_images WHERE venue_id = :venueId ORDER BY is_cover DESC, sort_order ASC LIMIT 1",
                new MapSqlParameterSource("venueId", venueId),
                (rs, rowNum) -> rs.getString("image_url"));
        return urls.isEmpty() ? null : urls.get(0);
    }

    public Map<UUID, String> findCoverImageUrls(Collection<UUID> venueIds) {
        if (venueIds == null || venueIds.isEmpty()) {
            return Collections.emptyMap();
        }
        Map<UUID, String> result = new HashMap<>();
        jdbc.query("""
                SELECT DISTINCT ON (venue_id) venue_id, image_url
                FROM venue_images
                WHERE venue_id IN (:venueIds)
                ORDER BY venue_id, is_cover DESC, sort_order ASC
                """, new MapSqlParameterSource("venueIds", new ArrayList<>(venueIds)), rs -> {
            result.put(UUID.fromString(rs.getString("venue_id")), rs.getString("image_url"));
        });
        return result;
    }

    private static boolean containsAny(String haystack, String... needles) {
        for (String n : needles) {
            if (haystack.contains(n)) return true;
        }
        return false;
    }

    private static String safeAltText(String venueName) {
        if (venueName == null || venueName.isBlank()) return "Sports Arena";
        return venueName.trim().length() > 255 ? venueName.trim().substring(0, 255) : venueName.trim();
    }
}
