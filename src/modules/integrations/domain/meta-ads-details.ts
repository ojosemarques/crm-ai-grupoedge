/**
 * Read-only descriptions of Meta ads and ad sets kept for reporting. Only
 * presentation fields are stored: no audience member data and no credentials.
 */
type Raw = Record<string, unknown>;

const text = (value: unknown, max = 2_000) => typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
const record = (value: unknown): Raw | null => value && typeof value === "object" && !Array.isArray(value) ? value as Raw : null;
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const names = (value: unknown, limit = 20) => list(value).flatMap((item) => {
  const name = text(record(item)?.name ?? item, 200);
  return name ? [name] : [];
}).slice(0, limit);
const cents = (value: unknown) => typeof value === "string" && /^[0-9]{1,15}$/.test(value) ? Number(value) : null;
const httpUrl = (value: unknown) => {
  const url = text(value, 2_000);
  return url && /^https:\/\//i.test(url) ? url : null;
};

export const META_AD_DETAIL_FIELDS = "id,created_time,effective_status,creative{id,name,object_type,title,body,call_to_action_type,thumbnail_url,image_url,video_id,link_url,object_story_spec,asset_feed_spec}";
export const META_ADSET_DETAIL_FIELDS = "id,effective_status,optimization_goal,billing_event,bid_strategy,daily_budget,lifetime_budget,start_time,end_time,targeting";
export const META_VIDEO_INSIGHT_FIELDS = ["video_thruplay_watched_actions", "video_p25_watched_actions", "video_p50_watched_actions", "video_p75_watched_actions", "video_p100_watched_actions", "video_avg_time_watched_actions"] as const;

export function normalizeMetaAdDetails(raw: Raw) {
  const creative = record(raw.creative) ?? {};
  const story = record(creative.object_story_spec) ?? {};
  const linkData = record(story.link_data) ?? {};
  const videoData = record(story.video_data) ?? {};
  const feed = record(creative.asset_feed_spec) ?? {};
  const firstFeed = (key: string) => text(record(list(feed[key])[0])?.text);
  const objectType = text(creative.object_type, 40);
  const format = list(linkData.child_attachments).length ? "carousel"
    : creative.video_id || videoData.video_id || objectType === "VIDEO" ? "video"
      : objectType === "PHOTO" || creative.image_url || linkData.image_hash || linkData.picture ? "image"
        : objectType?.toLowerCase() ?? null;
  const cta = record(linkData.call_to_action) ?? record(videoData.call_to_action);
  return {
    format,
    creativeId: text(creative.id, 40),
    creativeName: text(creative.name, 255),
    title: text(creative.title, 500) ?? text(linkData.name, 500) ?? text(videoData.title, 500) ?? firstFeed("titles"),
    body: text(creative.body) ?? text(linkData.message) ?? text(videoData.message) ?? firstFeed("bodies"),
    callToAction: text(creative.call_to_action_type, 60) ?? text(cta?.type, 60),
    linkUrl: httpUrl(creative.link_url) ?? httpUrl(linkData.link) ?? httpUrl(record(cta?.value)?.link) ?? httpUrl(record(list(feed.link_urls)[0])?.website_url),
    thumbnailUrl: httpUrl(creative.thumbnail_url) ?? httpUrl(creative.image_url) ?? httpUrl(videoData.image_url) ?? httpUrl(linkData.picture),
    imageUrl: httpUrl(creative.image_url) ?? httpUrl(linkData.picture),
    videoId: text(creative.video_id, 40) ?? text(videoData.video_id, 40),
    // Lead ads point to the instant form they use; this links native form leads back to the ad.
    leadFormId: text(record(cta?.value)?.lead_gen_form_id, 40),
    createdTime: text(raw.created_time, 40),
    effectiveStatus: text(raw.effective_status, 40),
  };
}

export function normalizeMetaAdSetDetails(raw: Raw) {
  const targeting = record(raw.targeting) ?? {};
  const geo = record(targeting.geo_locations) ?? {};
  return {
    effectiveStatus: text(raw.effective_status, 40),
    optimizationGoal: text(raw.optimization_goal, 60),
    billingEvent: text(raw.billing_event, 60),
    bidStrategy: text(raw.bid_strategy, 60),
    dailyBudgetCents: cents(raw.daily_budget),
    lifetimeBudgetCents: cents(raw.lifetime_budget),
    startTime: text(raw.start_time, 40),
    endTime: text(raw.end_time, 40),
    audience: {
      ageMin: typeof targeting.age_min === "number" ? targeting.age_min : null,
      ageMax: typeof targeting.age_max === "number" ? targeting.age_max : null,
      genders: list(targeting.genders).filter((value): value is number => typeof value === "number").map((value) => value === 1 ? "masculino" : value === 2 ? "feminino" : String(value)),
      countries: list(geo.countries).flatMap((value) => typeof value === "string" ? [value] : []).slice(0, 20),
      regions: names(geo.regions),
      cities: names(geo.cities),
      customAudiences: names(targeting.custom_audiences),
      excludedAudiences: names(targeting.excluded_custom_audiences),
      interests: names(list(targeting.flexible_spec).flatMap((spec) => list(record(spec)?.interests))),
      advantageAudience: record(targeting.targeting_automation)?.advantage_audience === 1,
    },
    placements: {
      publisherPlatforms: list(targeting.publisher_platforms).flatMap((value) => typeof value === "string" ? [value] : []),
      facebookPositions: list(targeting.facebook_positions).flatMap((value) => typeof value === "string" ? [value] : []),
      instagramPositions: list(targeting.instagram_positions).flatMap((value) => typeof value === "string" ? [value] : []),
      automatic: !targeting.publisher_platforms,
    },
  };
}

/** Video insight lists become provider actions such as "video_p25" so they are stored with the daily fact. */
export function metaVideoActions(insight: Raw) {
  return META_VIDEO_INSIGHT_FIELDS.flatMap((field) => list(insight[field]).flatMap((item) => {
    const value = record(item)?.value;
    if (typeof value !== "string" || !/^[0-9]+(?:\.[0-9]+)?$/.test(value)) return [];
    return [{ action_type: field.replace(/_watched_actions$/, "").replace(/^video_avg_time$/, "video_avg_time_seconds"), value: String(Math.round(Number(value))) }];
  }).slice(0, 1));
}
