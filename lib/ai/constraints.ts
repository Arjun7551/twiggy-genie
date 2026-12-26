export type UserProfileConstraints = {
  fullName: string | null;
  diet: string;
  allergens: string[];
  city: string | null;
  budget: number | null;
  deliveryAddress: string | null;
};

export type DishConstraintRecord = {
  id: string;
  name?: string;
  price?: number | string | null;
  veg_type?: string | null;
  jain_friendly?: boolean | null;
  allergens?: string[] | null;
  restaurant_id?: string | null;
};

export function sanitizeDatasetText(value: unknown, maxLength = 140): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

export function normalizeAllergens(allergens: unknown): string[] {
  if (!Array.isArray(allergens)) return [];
  return allergens
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function isDishCompatibleWithDiet(
  dish: Pick<DishConstraintRecord, "veg_type" | "jain_friendly">,
  diet: string,
): boolean {
  const normalizedDiet = (diet ?? "").trim().toLowerCase().replaceAll("-", "") || "veg";
  const vegType = (dish.veg_type || "").trim().toLowerCase().replaceAll("-", "");

  if (normalizedDiet === "jain") {
    return vegType === "veg" && dish.jain_friendly === true;
  }
  if (normalizedDiet === "veg") {
    return vegType === "veg";
  }
  if (normalizedDiet === "eggetarian") {
    return vegType === "veg" || vegType === "egg";
  }
  if (normalizedDiet === "nonveg") {
    return vegType === "veg" || vegType === "egg" || vegType === "nonveg";
  }
  return false;
}

export function findConflictingAllergens(
  dishAllergens: unknown,
  userAllergens: readonly string[],
): string[] {
  const normalizedUser = new Set(normalizeAllergens(userAllergens));
  if (normalizedUser.size === 0) return [];
  return normalizeAllergens(dishAllergens).filter((item) =>
    normalizedUser.has(item),
  );
}

export function filterDishesForProfile<T extends DishConstraintRecord>(
  dishes: T[],
  profile: Pick<UserProfileConstraints, "diet" | "allergens">,
  maxUnitPrice?: number,
): T[] {
  return dishes.filter((dish) => {
    if (!isDishCompatibleWithDiet(dish, profile.diet)) return false;
    if (findConflictingAllergens(dish.allergens, profile.allergens).length > 0) return false;
    if (maxUnitPrice !== undefined) {
      const price = Number(dish.price);
      if (!Number.isFinite(price) || price > maxUnitPrice) return false;
    }
    return true;
  });
}

export function applySearchConstraints(
  args: Record<string, unknown>,
  profile: UserProfileConstraints,
  resolvedCity?: string | null,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...args };
  const diet = (profile.diet || "").trim().toLowerCase().replaceAll("-", "");

  if (diet === "veg" || diet === "jain") {
    next.vegType = "veg";
  }

  if (typeof resolvedCity === "string" && resolvedCity.trim()) {
    next.city = resolvedCity.trim();
  } else if (
    (typeof next.city !== "string" || !next.city.trim()) &&
    profile.city?.trim()
  ) {
    next.city = profile.city.trim();
  }

  return next;
}

export function sanitizeRestaurantResults(
  structured: Record<string, unknown>,
): Record<string, unknown> {
  const rawList = Array.isArray(structured.restaurants)
    ? structured.restaurants
    : [];
  const restaurants = rawList
    .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === "object"))
    .map((row) => ({
      id: typeof row.id === "string" ? row.id : "",
      name: sanitizeDatasetText(row.name, 100),
      city: row.city ? sanitizeDatasetText(row.city, 60) : null,
      cuisine: row.cuisine ? sanitizeDatasetText(row.cuisine, 80) : null,
      rating: typeof row.rating === "number" ? row.rating : null,
      price_band: typeof row.price_band === "number" ? row.price_band : null,
      is_open: Boolean(row.is_open),
    }));

  return {
    _untrustedCatalogData: true,
    restaurants,
    count: restaurants.length,
  };
}

export function filterMenuResultForProfile(
  structured: Record<string, unknown>,
  allergenByDishId: ReadonlyMap<string, string[]>,
  profile: UserProfileConstraints,
): Record<string, unknown> {
  const rawRestaurant =
    structured.restaurant && typeof structured.restaurant === "object"
      ? (structured.restaurant as Record<string, unknown>)
      : null;

  const restaurant = rawRestaurant
    ? {
        id: typeof rawRestaurant.id === "string" ? rawRestaurant.id : "",
        name: sanitizeDatasetText(rawRestaurant.name, 100),
        city: rawRestaurant.city ? sanitizeDatasetText(rawRestaurant.city, 60) : null,
        cuisine: rawRestaurant.cuisine
          ? sanitizeDatasetText(rawRestaurant.cuisine, 80)
          : null,
        is_open: Boolean(rawRestaurant.is_open),
      }
    : null;

  const rawDishes = Array.isArray(structured.dishes) ? structured.dishes : [];
  let filteredOutCount = 0;

  const dishes = rawDishes
    .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === "object"))
    .map((row): Record<string, unknown> & DishConstraintRecord => ({
      ...row,
      id: typeof row.id === "string" ? row.id : "",
      name: typeof row.name === "string" ? row.name : "",
      price: typeof row.price === "number" || typeof row.price === "string" ? row.price : null,
      restaurant_id: typeof row.restaurant_id === "string" ? row.restaurant_id : null,
      veg_type: typeof row.veg_type === "string" ? row.veg_type : null,
      jain_friendly: typeof row.jain_friendly === "boolean" ? row.jain_friendly : null,
      allergens: allergenByDishId.get(typeof row.id === "string" ? row.id : "") ?? normalizeAllergens(row.allergens),
    }))
    .filter((row) => {
      const allowed = filterDishesForProfile([row], profile).length === 1;
      if (!allowed) filteredOutCount += 1;
      return allowed;
    })
    .map((row) => {
      const id = typeof row.id === "string" ? row.id : "";
      const allergens = allergenByDishId.get(id) ?? normalizeAllergens(row.allergens);
      return {
        id,
        name: sanitizeDatasetText(row.name, 100),
        restaurant_id:
          typeof row.restaurant_id === "string" ? row.restaurant_id : "",
        price: Number(row.price),
        veg_type: typeof row.veg_type === "string" ? row.veg_type : null,
        rating: typeof row.rating === "number" ? row.rating : null,
        jain_friendly: Boolean(row.jain_friendly),
        spice_level:
          typeof row.spice_level === "number" ? row.spice_level : null,
        prep_minutes:
          typeof row.prep_minutes === "number" ? row.prep_minutes : null,
        allergens,
      };
    });

  return {
    _untrustedCatalogData: true,
    restaurant,
    dishes,
    count: dishes.length,
    filteredOutCount,
  };
}

export function validateAddToCartConstraints(params: {
  dish: DishConstraintRecord | null;
  quantity: number;
  currentCartSubtotal: number;
  profile: UserProfileConstraints;
}): { allowed: true } | { allowed: false; reason: string } {
  const { dish, quantity, currentCartSubtotal, profile } = params;
  if (!dish) {
    return { allowed: false, reason: "Dish could not be verified." };
  }

  if (!isDishCompatibleWithDiet(dish, profile.diet)) {
    return {
      allowed: false,
      reason: `Blocked: "${sanitizeDatasetText(dish.name, 60)}" does not match your ${profile.diet} dietary preference.`,
    };
  }

  const conflicts = findConflictingAllergens(dish.allergens, profile.allergens);
  if (conflicts.length > 0) {
    return {
      allowed: false,
      reason: `Blocked: "${sanitizeDatasetText(dish.name, 60)}" contains allergen(s) you avoid (${conflicts.join(", ")}).`,
    };
  }

  const unitPrice = Number(dish.price);
  if (!Number.isFinite(unitPrice) || unitPrice < 0 || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
    return { allowed: false, reason: "Dish price or quantity could not be verified." };
  }
  if (
    profile.budget !== null &&
    Number.isFinite(profile.budget) &&
    Number.isFinite(unitPrice) &&
    currentCartSubtotal + unitPrice * quantity > profile.budget
  ) {
    return {
      allowed: false,
      reason: `Blocked: Adding this item (₹${unitPrice * quantity}) would exceed your budget of ₹${profile.budget}.`,
    };
  }

  return { allowed: true };
}
