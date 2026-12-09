import { useEffect, useState, useCallback } from "react";
import { useSelector } from "react-redux";
import { useDebounce } from "use-debounce";
import API from "../utils/axiosInstance";
import toast from "../utils/toast";
import { addToCart } from "../redux/slices/cartSlice";

// .env: EXPO_PUBLIC_API_URL=https://ecomapi.disgenservices.in/api/v1
const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
// Images server root se aati hain (/api/v1 ke bina)
const IMAGE_BASE = API_URL.replace(/\/api\/v1$/, "");

export default function useProducts(
  dispatch,
  selectedBrands = [],
  selectedSort = "relevance"
) {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [priceRange, setPriceRange] = useState([0, 90000]);
  const [addingToCart, setAddingToCart] = useState(null);

  // Backend ne jo sort actually apply kiya (response me `sortBy`)
  const [appliedSort, setAppliedSort] = useState("relevance");

  const keyword = useSelector((state) => state?.search?.keyword) || "";

  const [debouncedKeyword] = useDebounce(keyword, 300);
  const [debouncedPriceRange] = useDebounce(priceRange, 300);

  // Brand IDs array ko string bana lo taaki dependency stable rahe
  const brandKey = Array.isArray(selectedBrands)
    ? selectedBrands.join(",")
    : "";

  /* RESET PAGE */
  useEffect(() => {
    setPage(1);
  }, [
    debouncedKeyword,
    debouncedPriceRange,
    selectedCategory,
    brandKey,
    selectedSort,
  ]);

  /* FETCH PRODUCTS */
  const fetchProducts = useCallback(async () => {
    try {
      if (page === 1) setLoading(true);
      else setLoadingMore(true);

      let query = `/product/all?page=${page}`;

      if (debouncedKeyword.trim()) {
        query += `&keyword=${encodeURIComponent(debouncedKeyword.trim())}`;
      }

      if (selectedCategory) {
        query += `&category=${selectedCategory}`;
      }

      if (brandKey) {
        query += `&brand=${brandKey}`;
      }

      query += `&price[gte]=${debouncedPriceRange[0]}&price[lte]=${debouncedPriceRange[1]}`;

      if (selectedSort && selectedSort !== "relevance") {
        query += `&sort=${selectedSort}`;
      }

      const { data } = await API.get(query);

      const incomingProducts = Array.isArray(data.products) ? data.products : [];
      if (page === 1) {
        setProducts(incomingProducts);
      } else {
        setProducts((current) => {
          const existingIds = new Set(current.map((product) => String(product.id)));
          return [
            ...current,
            ...incomingProducts.filter((product) => !existingIds.has(String(product.id))),
          ];
        });
      }

      const total = data.filteredProductsCount || 0;
      const perPage = data.resultPerPage || 1;

      setTotalPages(Math.ceil(total / perPage));
      setAppliedSort(data.sortBy || "relevance");
    } catch (err) {
      toast.error("❌ Failed to load products");
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [
    page,
    debouncedKeyword,
    debouncedPriceRange,
    selectedCategory,
    brandKey,
    selectedSort,
  ]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  /* ➕ ADD TO CART */
  const handleAddToCart = async ({ productId, quantity = 1, animationOrigin }) => {
    try {
      setAddingToCart(productId);

      await dispatch(addToCart({ productId, quantity, animationOrigin })).unwrap();
    } catch (err) {
      toast.error(err?.message || "Failed to add to cart");
    } finally {
      setAddingToCart(null);
    }
  };

  /* HELPERS */
  const getPrice = (p) =>
    p.general?.salePrice ?? p.general?.regularPrice ?? p.price ?? 0;

  const getOriginalPrice = (p) => {
    if (
      p.general?.salePrice != null &&
      p.general?.regularPrice != null &&
      p.general.salePrice < p.general.regularPrice
    ) {
      return p.general.regularPrice;
    }
    return null;
  };

  const getDiscount = (p) => {
    const orig = getOriginalPrice(p);
    if (!orig) return null;
    const sale = getPrice(p);
    return Math.round(((orig - sale) / orig) * 100);
  };

  const getStock = (p) => Number(p?.inventory?.currentStock ?? 0);

  const isStockTracked = (p) =>
    !!p?.inventory?.manageStock && p?.inventory?.stockStatus !== "backorder";

  const isInStock = (p) => {
    if (p?.inStock === false) return false;

    const inv = p?.inventory;
    if (inv) {
      if (inv.stockStatus === "out_of_stock") return false;
      if (isStockTracked(p)) return getStock(p) > 0;
      return inv.stockStatus ? inv.stockStatus !== "out_of_stock" : true;
    }

    return p?.inStock ?? false;
  };

  const isLowStock = (p) => {
    const alertAt = Number(p?.inventory?.lowStockAlert ?? 0);
    const stock = getStock(p);
    return isStockTracked(p) && alertAt > 0 && stock > 0 && stock <= alertAt;
  };

  const getName = (p) => p.productName || p.name || "Unnamed Product";

  const getPrimaryCategory = (p) =>
    p.categories?.length ? p.categories[0].name : null;

  const getBrand = (p) => (p.brands?.length ? p.brands[0].name : null);

  // "/uploads/xyz.jpg" -> full URL (RN <Image source={{ uri }} /> ke liye)
  const getImageUrl = (relativeUrl) => {
    if (!relativeUrl) return "";

    // Already full URL — as-is
    if (/^https?:\/\//i.test(relativeUrl)) {
      return relativeUrl;
    }

    return `${IMAGE_BASE}${relativeUrl.startsWith("/") ? "" : "/"}${relativeUrl}`;
  };

  const getThumbnail = (p) =>
    getImageUrl(p?.thumbnail?.url) || getImageUrl(p?.images?.[0]?.url);

  const buildOptionCounts = (getValue) => {
    if (!Array.isArray(products)) return [];

    const counts = new Map();

    products.forEach((product) => {
      const rawValue = getValue(product);
      const values = Array.isArray(rawValue) ? rawValue : [rawValue];

      values
        .filter((value) => value !== undefined && value !== null && value !== "")
        .forEach((value) => {
          const key = String(value);
          counts.set(key, (counts.get(key) || 0) + 1);
        });
    });

    return Array.from(counts.entries())
      .map(([label, count]) => ({ id: label, label, count }))
      .sort((first, second) => second.count - first.count);
  };

  const getProductTypes = () => buildOptionCounts((p) => p?.type || p?.teaType);

  const getPackagingOptions = () => buildOptionCounts((p) => p?.packaging);

  const getTeaFormOptions = () => buildOptionCounts((p) => p?.teaForm || p?.form);

  const getRatingOptions = () => {
    if (!Array.isArray(products)) return [];

    const thresholds = [4, 3, 2, 1];

    return thresholds
      .map((threshold) => ({
        value: threshold,
        count: products.filter(
          (product) => Number(product?.ratings || 0) >= threshold
        ).length,
      }))
      .filter((option) => option.count > 0);
  };

  return {
    products,
    categories,
    setCategories,

    selectedCategory,
    setSelectedCategory,

    loading,
    loadingMore,

    page,
    setPage,

    totalPages,

    priceRange,
    setPriceRange,

    addingToCart,

    appliedSort,

    handleAddToCart,

    helpers: {
      getPrice,
      getOriginalPrice,
      getDiscount,
      getStock,
      isInStock,
      isLowStock,
      getName,
      getPrimaryCategory,
      getBrand,
      getImageUrl,
      getThumbnail,
      getProductTypes,
      getPackagingOptions,
      getTeaFormOptions,
      getRatingOptions,
    },
  };
}
