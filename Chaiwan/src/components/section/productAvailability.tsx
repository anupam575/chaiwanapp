export interface ProductInventory {
  stockStatus?: "in_stock" | "out_of_stock" | "backorder" | string;
  manageStock?: boolean;
  currentStock?: number | string | null;
  lowStockAlert?: number | string | null;
}

export interface ProductAvailabilitySource {
  isAvailable?: boolean;
  inventory?: ProductInventory | null;
}

export interface ProductAvailability {
  available: boolean;
  currentStock: number;
  stockTracked: boolean;
  backorder: boolean;
  lowStockAlert: number;
}

/** Resolve sellable stock from the product API without using initialStock. */
export function getProductAvailability(
  product?: ProductAvailabilitySource | null
): ProductAvailability {
  const inventory: ProductInventory = product?.inventory ?? {};
  const currentStock = Number(inventory.currentStock ?? 0);
  const stockTracked =
    Boolean(inventory.manageStock) && inventory.stockStatus !== "backorder";

  const apiAvailability =
    typeof product?.isAvailable === "boolean"
      ? product.isAvailable
      : typeof inventory.stockStatus === "string"
        ? inventory.stockStatus === "in_stock" || inventory.stockStatus === "backorder"
        : currentStock > 0;

  return {
    available: apiAvailability && (!stockTracked || currentStock > 0),
    currentStock,
    stockTracked,
    backorder: inventory.stockStatus === "backorder",
    lowStockAlert: Number(inventory.lowStockAlert ?? 0),
  };
}