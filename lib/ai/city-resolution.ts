export const SUPPORTED_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export type SupportedCity = (typeof SUPPORTED_CITIES)[number];

const CITY_ALIASES: ReadonlyArray<readonly [string, SupportedCity]> = [
  ["new delhi", "Delhi"],
  ["bengaluru", "Bengaluru"],
  ["bangalore", "Bengaluru"],
  ["mumbai", "Mumbai"],
  ["bombay", "Mumbai"],
  ["delhi", "Delhi"],
  ["hyderabad", "Hyderabad"],
  ["chennai", "Chennai"],
  ["madras", "Chennai"],
  ["pune", "Pune"],
  ["poona", "Pune"],
];

const ALIAS_TO_CITY = new Map(CITY_ALIASES.map(([alias, city]) => [alias, city]));

const LOCATION_STOP_WORDS = new Set([
  "me",
  "my",
  "here",
  "you",
  "us",
  "home",
  "office",
  "work",
  "town",
  "area",
  "place",
  "places",
  "nearby",
  "city",
  "downtown",
  "budget",
  "mind",
  "mood",
  "general",
  "time",
  "hurry",
  "restaurant",
  "restaurants",
  "option",
  "options",
  "order",
  "orders",
  "veg",
  "vegetarian",
  "jain",
  "dinner",
  "lunch",
  "breakfast",
  "spicy",
  "open",
  "today",
  "tonight",
  "now",
  "the",
  "and",
  "for",
]);

const NEAR_ME_PATTERN =
  /\b(?:near me|around me|close to me|nearby|around here|near my (?:place|home|address|location)|my location|current location)\b/i;

const LOCATION_WORD_PATTERN = /\b(?:in|around|near|at|from)\s+([a-z]{3,40})\b/gi;

const NEGATION_BEFORE_PATTERN =
  /(?:\bnot\b|\bexcept\b|\bwithout\b|\bexcluding\b|\binstead of\b|\brather than\b)\s+$/i;

export type CityMessage = {
  role: "user" | "assistant";
  content: string;
};

export type CityResolution =
  | {
      status: "resolved";
      city: string;
      source: "request" | "conversation" | "profile" | "saved_location";
    }
  | { status: "unsupported"; city: string }
  | { status: "ambiguous"; cities: string[] }
  | { status: "missing" };

type MessageCityRead =
  | { status: "none" }
  | { status: "near_me" }
  | { status: "resolved"; city: string }
  | { status: "unsupported"; city: string }
  | { status: "ambiguous"; cities: string[] };

export function canonicalCityName(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const key = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (!key) return null;
  return ALIAS_TO_CITY.get(key) ?? null;
}

export function genieComposerPlaceholder(city: string | null | undefined): string {
  const trimmed = typeof city === "string" ? city.trim() : "";
  if (!trimmed) {
    return "Ask Mirchi-Jin... (e.g. 'vegetarian restaurants near you')";
  }
  const label = canonicalCityName(trimmed) ?? trimmed;
  return `Ask Mirchi-Jin... (e.g. 'vegetarian restaurants in ${label}')`;
}

export function emptyRestaurantSearchMessage(
  city: string,
  diet: string,
  userText: string,
): string {
  const normalizedDiet = diet.trim().toLowerCase().replaceAll("-", "");
  const asksForVegetarian = /\b(vegetarian|veg)\b/i.test(userText);
  const label =
    normalizedDiet === "jain" && !asksForVegetarian
      ? "Jain restaurants"
      : normalizedDiet === "veg" || asksForVegetarian
        ? "vegetarian restaurants"
        : normalizedDiet === "eggetarian"
          ? "eggetarian restaurants"
          : "restaurants";
  return `I couldn't find matching ${label} in ${city}. Try changing your cuisine or filters.`;
}

export function restaurantSearchFailureMessage(
  kind: "timeout" | "unavailable" | "auth",
  city: string | null,
): string {
  if (kind === "auth") {
    return "Your session expired. Please sign in again to continue.";
  }
  const place = city ? ` in ${city}` : "";
  if (kind === "timeout") {
    return `The restaurant search${place} took too long. Please try again.`;
  }
  return `The restaurant search${place} is temporarily unavailable. Please try again.`;
}

export function unresolvedCityToolResult(
  decision: Exclude<CityResolution, { status: "resolved" }>,
): {
  status: "blocked" | "error";
  summary: string;
  responsePayload: Record<string, unknown>;
} {
  if (decision.status === "unsupported") {
    const summary = `I can't search in ${decision.city}. Supported cities are ${SUPPORTED_CITIES.join(", ")}.`;
    return {
      status: "error",
      summary,
      responsePayload: {
        outcome: "unsupported_city",
        city: decision.city,
        error: summary,
        guidance: `${summary} Do not substitute the profile city and do not describe this as a timeout.`,
      },
    };
  }
  if (decision.status === "ambiguous") {
    const summary = `Which city should I search: ${decision.cities.join(" or ")}?`;
    return {
      status: "blocked",
      summary,
      responsePayload: {
        outcome: "ambiguous_city",
        cities: decision.cities,
        guidance: `${summary} Do not use the profile city until the user chooses.`,
      },
    };
  }
  const summary = `Which city should I search? Supported cities are ${SUPPORTED_CITIES.join(", ")}.`;
  return {
    status: "blocked",
    summary,
    responsePayload: {
      outcome: "missing_city",
      guidance: summary,
    },
  };
}

export function resolveSearchCity(params: {
  messages: readonly CityMessage[];
  profileCity: string | null;
}): CityResolution {
  const userMessages = params.messages.filter((message) => message.role === "user");
  const latest = userMessages.at(-1);
  const latestRead = interpretCityMessage(latest?.content ?? "");
  const latestResolution = applyProfileFallback(latestRead, params.profileCity, "request");
  if (latestResolution) return latestResolution;

  for (let index = userMessages.length - 2; index >= 0; index -= 1) {
    const prior = interpretCityMessage(userMessages[index]?.content ?? "");
    const priorResolution = applyProfileFallback(prior, params.profileCity, "conversation");
    if (priorResolution) return priorResolution;
  }

  const profileCity = canonicalProfileCity(params.profileCity);
  if (profileCity) {
    return { status: "resolved", city: profileCity, source: "profile" };
  }
  return { status: "missing" };
}

function canonicalProfileCity(profileCity: string | null): string | null {
  if (!profileCity?.trim()) return null;
  return canonicalCityName(profileCity) ?? profileCity.trim();
}

function applyProfileFallback(
  read: MessageCityRead,
  profileCity: string | null,
  source: "request" | "conversation",
): CityResolution | null {
  if (read.status === "none") return null;
  if (read.status === "near_me") {
    const city = canonicalProfileCity(profileCity);
    if (!city) return { status: "missing" };
    return { status: "resolved", city, source: "saved_location" };
  }
  if (read.status === "resolved") {
    return { status: "resolved", city: read.city, source };
  }
  return read;
}

function interpretCityMessage(text: string): MessageCityRead {
  const hits = findSupportedCityHits(text);
  if (hits.length > 0) {
    const affirmed = hits.filter((hit) => !isNegatedAt(text, hit.start));
    const uniqueAffirmed = uniqueCities(affirmed.map((hit) => hit.city));
    if (uniqueAffirmed.length === 1) {
      return { status: "resolved", city: uniqueAffirmed[0] };
    }
    if (uniqueAffirmed.length > 1) {
      return { status: "ambiguous", cities: uniqueAffirmed };
    }
    return { status: "ambiguous", cities: uniqueCities(hits.map((hit) => hit.city)) };
  }

  const unsupported = findUnsupportedCity(text);
  if (unsupported) return { status: "unsupported", city: unsupported };
  if (NEAR_ME_PATTERN.test(text)) return { status: "near_me" };
  return { status: "none" };
}

function findSupportedCityHits(text: string): Array<{ start: number; end: number; city: string }> {
  const lower = text.toLowerCase();
  const hits: Array<{ start: number; end: number; city: string }> = [];
  for (const [alias, city] of CITY_ALIASES) {
    const pattern = new RegExp(`\\b${alias.replace(/ /g, "\\s+")}\\b`, "gi");
    for (const match of lower.matchAll(pattern)) {
      if (match.index === undefined) continue;
      hits.push({ start: match.index, end: match.index + match[0].length, city });
    }
  }
  hits.sort((left, right) => left.start - right.start || right.end - left.end);
  const kept: Array<{ start: number; end: number; city: string }> = [];
  for (const hit of hits) {
    if (kept.some((existing) => hit.start < existing.end && hit.end > existing.start)) continue;
    kept.push(hit);
  }
  return kept;
}

function isNegatedAt(text: string, start: number): boolean {
  return NEGATION_BEFORE_PATTERN.test(text.slice(Math.max(0, start - 24), start).toLowerCase());
}

function findUnsupportedCity(text: string): string | null {
  const matches = text.toLowerCase().matchAll(LOCATION_WORD_PATTERN);
  for (const match of matches) {
    const candidate = match[1]?.toLowerCase() ?? "";
    if (!candidate || LOCATION_STOP_WORDS.has(candidate) || canonicalCityName(candidate)) continue;
    return candidate.charAt(0).toUpperCase() + candidate.slice(1);
  }
  return null;
}

function uniqueCities(cities: string[]): string[] {
  const unique: string[] = [];
  for (const city of cities) {
    if (!unique.includes(city)) unique.push(city);
  }
  return unique;
}
