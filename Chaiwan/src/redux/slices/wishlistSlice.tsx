import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import type { AxiosError } from "axios";
import API from "../../utils/axiosInstance";

// ============================================================
// TYPES
// ============================================================
export type ProductId = string | number;

export interface WishlistProduct {
  id?: ProductId; // Prisma product id (backend sends this)
  _id?: string;
  productId?: ProductId;
  // name, price, image etc. come from the backend
  [key: string]: unknown;
}

// Backend may return full product objects or just ids
export type WishlistEntry = WishlistProduct | string;

interface WishlistResponse {
  wishlist?: WishlistProduct[];
}

export interface WishlistState {
  items: WishlistProduct[]; // full product objects
  loading: boolean;
  error: string;
}

type ThunkConfig = { rejectValue: string };
const createThunk = createAsyncThunk.withTypes<ThunkConfig>();

const getErrorMessage = (error: unknown, fallback: string): string =>
  (error as AxiosError<{ message?: string }>)?.response?.data?.message || fallback;

// ============================================================
// THUNKS
// ============================================================

// GET /cart/wishlist -> full product objects
export const fetchWishlist = createThunk<WishlistProduct[], void>(
  "wishlist/fetchWishlist",
  async (_, { rejectWithValue }) => {
    try {
      const response = await API.get<WishlistResponse>("/cart/wishlist");
      return response?.data?.wishlist || [];
    } catch (error) {
      return rejectWithValue(getErrorMessage(error, "Failed to fetch wishlist"));
    }
  }
);

// POST /cart/wishlist/:productId
export const addToWishlist = createThunk<WishlistProduct[] | ProductId, ProductId>(
  "wishlist/addToWishlist",
  async (productId, { rejectWithValue }) => {
    try {
      const response = await API.post<WishlistResponse>(`/cart/wishlist/${productId}`);
      return response?.data?.wishlist ?? productId;
    } catch (error) {
      return rejectWithValue(getErrorMessage(error, "Failed to add to wishlist"));
    }
  }
);

// DELETE /cart/wishlist/:productId
export const removeFromWishlist = createThunk<WishlistProduct[] | ProductId, ProductId>(
  "wishlist/removeFromWishlist",
  async (productId, { rejectWithValue }) => {
    try {
      const response = await API.delete<WishlistResponse>(`/cart/wishlist/${productId}`);
      return response?.data?.wishlist ?? productId;
    } catch (error) {
      return rejectWithValue(getErrorMessage(error, "Failed to remove from wishlist"));
    }
  }
);

// ============================================================
// HELPERS
// ============================================================
// Backend (Prisma) products use `id`; older shapes used `_id` / `productId`.
const getId = (item: WishlistEntry | null | undefined): string => {
  if (typeof item === "string") return item;
  const id = item?.id ?? item?._id ?? item?.productId;
  return id !== undefined && id !== null ? String(id) : "";
};

// ============================================================
// SLICE
// ============================================================
const initialState: WishlistState = {
  items: [],
  loading: false,
  error: "",
};

const wishlistSlice = createSlice({
  name: "wishlist",
  initialState,
  reducers: {
    clearWishlist: (state) => {
      state.items = [];
    },
    clearWishlistError: (state) => {
      state.error = "";
    },
  },
  extraReducers: (builder) => {
    builder
      // FETCH
      .addCase(fetchWishlist.pending, (state) => {
        state.loading = true;
        state.error = "";
      })
      .addCase(fetchWishlist.fulfilled, (state, action) => {
        state.loading = false;
        state.items = action.payload || [];
      })
      .addCase(fetchWishlist.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload || "Failed to fetch wishlist";
      })

      // ADD
      .addCase(addToWishlist.fulfilled, (state, action) => {
        if (Array.isArray(action.payload)) {
          state.items = action.payload;
        }
      })
      .addCase(addToWishlist.rejected, (state, action) => {
        state.error = action.payload || "Failed to add to wishlist";
      })

      // REMOVE
      .addCase(removeFromWishlist.fulfilled, (state, action) => {
        if (Array.isArray(action.payload)) {
          state.items = action.payload;
        } else {
          const id = String(action.meta.arg);
          state.items = state.items.filter((item) => getId(item) !== id);
        }
      })
      .addCase(removeFromWishlist.rejected, (state, action) => {
        state.error = action.payload || "Failed to remove from wishlist";
      });
  },
});

export const { clearWishlist, clearWishlistError } = wishlistSlice.actions;
export default wishlistSlice.reducer;