/** Cart line types shared by FlashMenuClient and useCart (moved unchanged, composition phase 5). */
export type IncludedRice = 'WHITE' | 'CHAUFA' | '';
export function cartLineKey(id: string, rice: IncludedRice = '') { return rice ? `${id}:${rice}` : id; }
export interface Product {
  baseProductId?: string;
  riceChoice?: IncludedRice;
  hasGarnishes?: boolean;
  garnishParentId?: string | null;
  garnishLabel?: string | null;
  garnishImageUrl?: string | null;
  garnishSortOrder?: number;

  hasPresentations?: boolean;
  presentationParentId?: string | null;
  presentationLabel?: string | null;
  presentationSortOrder?: number;
  /** V1 clothing: colour and size of a garment variant (a presentation child). */
  variantColor?: string | null;
  variantColorHex?: string | null;
  variantSize?: string | null;
  /** V2 clothing: gallery of the garment; a photo may belong to one colour. */
  photos?: GarmentPhoto[];

  id: string;
  sku: string | null;
  name: string;
  description: string | null;
  imageUrl: string | null;
  video?: import("../../../lib/videos-api").ProductVideo | null;
  price: number;
  currency: string;
  available: boolean;
  availableQuantity: number | null;
  preparationMinutes: number;
}

export interface CartItem {
  lineTotal?: number;
  includedQuantity?: number;
  product: Product;
  quantity: number;
}

/** The last add that failed: `soldOut` when the API refused it because of the stock. */
export type AddFailure = { id: string; soldOut: boolean };

/** V2 clothing catalog. */
export type GarmentPhoto = { url: string; color: string | null };
export type SizeGuide = { measures: string[]; rows: { size: string; values: (number | null)[] }[] };
