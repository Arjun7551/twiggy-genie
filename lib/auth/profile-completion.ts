export type ProfileCompletionFields = {
  full_name?: string | null;
  city?: string | null;
  delivery_address?: string | null;
  delivery_lat?: number | null;
  delivery_lng?: number | null;
};

export function isProfileComplete(
  profile: ProfileCompletionFields | null | undefined,
): boolean {
  if (!profile) return false;
  const hasName = Boolean(profile.full_name?.trim());
  const hasCity = Boolean(profile.city?.trim());
  const hasAddress = Boolean(profile.delivery_address?.trim());
  const hasCoords =
    typeof profile.delivery_lat === "number" &&
    Number.isFinite(profile.delivery_lat) &&
    typeof profile.delivery_lng === "number" &&
    Number.isFinite(profile.delivery_lng);

  return hasName && hasCity && hasAddress && hasCoords;
}
