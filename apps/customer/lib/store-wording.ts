/** Restaurants show a menu; every other business shows its products. Unknown category = restaurant wording. */
export const browseLabel = (businessCategory: string | null | undefined) =>
  businessCategory && businessCategory !== "COMIDA" ? "Ver productos" : "Ver el menú";
