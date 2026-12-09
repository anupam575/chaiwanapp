type QuantityValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | {
      value?: string | number | null;
      quantity?: string | number | null;
      weight?: string | number | null;
      unit?: string | null;
      uom?: string | null;
      unitName?: string | null;
    };

export interface ProductQuantitySource {
  packSize?: QuantityValue;
  packageSize?: QuantityValue;
  netWeight?: QuantityValue;
  netQuantity?: QuantityValue;
  quantityLabel?: QuantityValue;
  weightUnit?: QuantityValue;
  quantityUnit?: QuantityValue;
  unit?: QuantityValue;
  purchaseUom?: QuantityValue;
  packQuantity?: number | string | null;
  quantityValue?: number | string | null;
  weight?: number | string | null;
  general?: {
    packSize?: QuantityValue;
    packageSize?: QuantityValue;
    netWeight?: QuantityValue;
    netQuantity?: QuantityValue;
    quantityValue?: number | string | null;
  } | null;
  inventory?: { unit?: QuantityValue } | null;
  shipping?: {
    weight?: number | string | null;
    weightUnit?: QuantityValue;
  } | null;
}

const clean = (value: QuantityValue): string => {
  if (value == null || typeof value === "boolean") return "";

  if (typeof value === "object") {
    const amount = value.value ?? value.quantity ?? value.weight;
    const unit = value.unit ?? value.uom ?? value.unitName;
    return amount != null && unit ? `${amount} ${String(unit).trim()}`.trim() : "";
  }

  return String(value).trim();
};

const isPositive = (value: unknown): boolean =>
  value != null && Number(value) > 0;

export function getProductQuantityLabel(
  product?: ProductQuantitySource | null
): string {
  if (!product) return "";

  const explicitValues: QuantityValue[] = [
    product.packSize,
    product.packageSize,
    product.netWeight,
    product.netQuantity,
    product.quantityLabel,
    product.general?.packSize,
    product.general?.packageSize,
    product.general?.netWeight,
    product.general?.netQuantity,
  ];

  const explicitValue = explicitValues.find((value) => clean(value));
  const explicitLabel =
    typeof explicitValue === "number"
      ? `${explicitValue} ${clean(
          product.weightUnit || product.quantityUnit || product.inventory?.unit
        )}`.trim()
      : clean(explicitValue);

  if (explicitLabel) return explicitLabel;

  const unit = clean(
    product.quantityUnit ||
      product.inventory?.unit ||
      product.unit ||
      product.purchaseUom
  );

  const quantity = product.packQuantity ?? product.quantityValue ?? product.general?.quantityValue;
  if (isPositive(quantity) && unit) return `${quantity} ${unit}`;

  const weight = product.shipping?.weight ?? product.weight;
  if (isPositive(weight)) {
    const weightUnit = clean(product.weightUnit || product.shipping?.weightUnit) || "kg";
    return `${weight} ${weightUnit}`;
  }

  return unit ? `Per ${unit}` : "";
}