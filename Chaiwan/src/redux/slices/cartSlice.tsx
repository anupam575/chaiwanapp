import { createSlice, createAsyncThunk, PayloadAction } from "@reduxjs/toolkit";
import type { AxiosError, AxiosResponse } from "axios";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { DeviceEventEmitter, Vibration } from "react-native";
import API from "../../utils/axiosInstance";
import { fetchWishlist } from "./wishlistSlice";
// `import type` => no runtime circular import with the store
import type { RootState } from "../store";

// ============================================================
// TYPES
// ============================================================
export interface CartItem {
  productId: number;
  quantity: number;
  // price, name, image etc. come from the backend
  [key: string]: unknown;
}

export interface Cart {
  items: CartItem[];
  savedItems: CartItem[];
  // pricing fields from backend
  [key: string]: unknown;
}

export interface CartNotice {
  message?: string;
  [key: string]: unknown;
}

export interface CartResponse {
  cart: Cart;
  notice?: CartNotice | null;
}

export interface GuestItem {
  productId: number;
  quantity: number;
}

export interface AddToCartPayload {
  productId: number | string;
  quantity?: number | string;
  animationOrigin?: CartAnimationOrigin;
}

export interface CartAnimationOrigin {
  x: number;
  y: number;
  width: number;
  height: number;
  imageUrl?: string;
  productName?: string;
}

export interface UpdateCartPayload {
  productId: number | string;
  quantity: number | string;
}

export interface BuyAgainResponse extends CartResponse {
  success?: boolean;
  message?: string;
  addedCount?: number;
  unavailable?: unknown[];
}

export interface RejectError {
  message?: string;
  loginRequired?: boolean;
  [key: string]: unknown;
}

type ThunkConfig = { state: RootState; rejectValue: RejectError | string };

const createThunk = createAsyncThunk.withTypes<ThunkConfig>();

// ============================================================
// HELPERS
// ============================================================
const getError = (err: unknown): RejectError | string => {
  const e = err as AxiosError<RejectError> & Error;
  return e?.response?.data || e?.message || "Something went wrong";
};

// 401 = session expire / invalid / stale redux user
const isAuthError = (err: unknown): boolean =>
  (err as AxiosError)?.response?.status === 401;

// ⚠️ ADJUST THIS ONE LINE to match your auth slice.
export const selectIsLoggedIn = (state: RootState): boolean =>
  Boolean((state as any).auth?.user);

// ============================================================
// GUEST CART (AsyncStorage)
// ============================================================
// Only { productId, quantity } pairs are stored on the device —
// prices are NEVER stored locally. To render the cart, the pairs are
// sent to POST /cart/guest. After login, fetchCart() sends them to
// POST /cart/merge once and clears them.
//
// NOTE: AsyncStorage is async (localStorage was sync), so every
// helper below returns a Promise.
const GUEST_KEY = "guestCart";

const readGuestItems = async (): Promise<GuestItem[]> => {
  try {
    const raw = await AsyncStorage.getItem(GUEST_KEY);
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeGuestItems = async (items: GuestItem[]): Promise<void> => {
  try {
    await AsyncStorage.setItem(GUEST_KEY, JSON.stringify(items));
  } catch {
    /* storage full / blocked — cart just won't persist */
  }
};

const clearGuestItems = async (): Promise<void> => {
  try {
    await AsyncStorage.removeItem(GUEST_KEY);
  } catch {
    /* ignore */
  }
};

const EMPTY_CART: Cart = { items: [], savedItems: [] };

// ============================================================
// "ADDED TO CART" FEEDBACK
// ============================================================
// Successful addToCart calls send their item and optional card position to
// the global animation host. UI feedback stays outside the thunk.
export const CART_ITEM_ADDED_EVENT = "cart:item-added";

export interface CartAddedEventPayload {
  productId: number;
  item?: CartItem;
  origin?: CartAnimationOrigin;
}

const announceCartAdded = (
  cartResponse: CartResponse,
  productId: number,
  origin?: CartAnimationOrigin,
): void => {
  try {
    Vibration.vibrate(30);
  } catch {
    // Feedback is optional; it must never interrupt cart updates.
  }
  const item = cartResponse?.cart?.items?.find(
    (cartItem) => Number(cartItem.productId) === productId,
  );
  try {
    DeviceEventEmitter.emit(
      CART_ITEM_ADDED_EVENT,
      { productId, item, origin } as CartAddedEventPayload,
    );
  } catch {
    // Animation feedback must not fail a successful cart update.
  }
};

// Rejected with this when a guest taps something that needs an
// account (save for later, move to wishlist). The screen reads
// `loginRequired` and navigates to the Login screen.
const LOGIN_REQUIRED: RejectError = {
  message: "Please login to continue",
  loginRequired: true,
};

// Prices the guest lines on the backend, then syncs storage with
// what the backend accepted (deleted products dropped, quantities capped).
const loadGuestCart = async (): Promise<CartResponse> => {
  const items = await readGuestItems();
  if (items.length === 0) return { cart: EMPTY_CART, notice: null };

  const res = await API.post<CartResponse>("/cart/guest", { items });

  await writeGuestItems(
    (res.data?.cart?.items || []).map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
    }))
  );

  return res.data; // { cart, notice }
};

// ------------------------------------------------------------
// Guest helpers — used when logged out AND as a fallback when a
// "logged in" request gets 401 (stale session).
// ------------------------------------------------------------
const addToGuestCart = async (data: AddToCartPayload): Promise<CartResponse> => {
  const productId = Number(data?.productId);
  const quantity = data?.quantity === undefined ? 1 : Number(data.quantity);

  if (!Number.isInteger(productId) || productId <= 0) {
    throw new Error("Product is required");
  }
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new Error("Invalid quantity");
  }

  const items = await readGuestItems();
  const line = items.find((i) => Number(i.productId) === productId);
  if (line) {
    line.quantity = Number(line.quantity) + quantity;
  } else {
    items.push({ productId, quantity });
  }
  await writeGuestItems(items);

  return loadGuestCart();
};

const updateGuestCart = async (data: UpdateCartPayload): Promise<CartResponse> => {
  const productId = Number(data?.productId);
  const quantity = Number(data?.quantity);
  const items = await readGuestItems();

  const next =
    quantity <= 0
      ? items.filter((i) => Number(i.productId) !== productId)
      : items.map((i) =>
          Number(i.productId) === productId ? { ...i, quantity } : i
        );

  await writeGuestItems(next);
  return loadGuestCart();
};

const removeFromGuestCart = async (
  productId: number | string
): Promise<CartResponse> => {
  const items = await readGuestItems();
  await writeGuestItems(
    items.filter((i) => Number(i.productId) !== Number(productId))
  );
  return loadGuestCart();
};

// Two screens can call fetchCart() at the same moment right after
// login. Sharing one in-flight merge request stops the guest items
// from being added to the account cart twice.
let mergePromise: Promise<AxiosResponse<CartResponse>> | null = null;

// ============================================================
// THUNKS
// ============================================================

/* 🔥 GET CART
   - guest      -> price the stored items via /cart/guest
   - logged in  -> merge any leftover guest items first, else GET /cart
   - 401        -> session invalid, fall back to the guest cart */
export const fetchCart = createThunk<Cart, void>(
  "cart/fetchCart",
  async (_, thunkAPI) => {
    try {
      if (!selectIsLoggedIn(thunkAPI.getState())) {
        const result = await loadGuestCart();
        return result.cart;
      }

      const guestItems = await readGuestItems();
      if (guestItems.length > 0) {
        if (!mergePromise) {
          mergePromise = API.post<CartResponse>("/cart/merge", {
            items: guestItems,
          }).finally(() => {
            mergePromise = null;
          });
        }
        const res = await mergePromise;
        await clearGuestItems();
        return res.data.cart;
      }

      const res = await API.get<CartResponse>("/cart");
      return res.data.cart;
    } catch (err) {
      // Session expired / stale user -> show guest cart (guest items
      // are NOT deleted, since the merge never succeeded).
      if (isAuthError(err)) {
        try {
          const result = await loadGuestCart();
          return result.cart;
        } catch (guestErr) {
          return thunkAPI.rejectWithValue(getError(guestErr));
        }
      }
      return thunkAPI.rejectWithValue(getError(err));
    }
  }
);

// NOTE: Every mutation returns { cart, notice } straight from the
// backend, so no extra GET /cart is needed and `notice` (quantity cap /
// stock messages) reaches the screen.

/* ➕ ADD TO CART */
export const addToCart = createThunk<CartResponse, AddToCartPayload>(
  "cart/addToCart",
  async (data, thunkAPI) => {
    try {
      if (!selectIsLoggedIn(thunkAPI.getState())) {
        const result = await addToGuestCart(data);
        announceCartAdded(result, Number(data.productId), data.animationOrigin);
        return result;
      }

      const { animationOrigin, ...requestData } = data;
      const res = await API.post<CartResponse>("/cart/add", requestData);
      announceCartAdded(res.data, Number(data.productId), animationOrigin);
      return res.data;
    } catch (err) {
      // stale login / expired session -> add to guest cart
      if (isAuthError(err)) {
        try {
          const result = await addToGuestCart(data);
          announceCartAdded(result, Number(data.productId), data.animationOrigin);
          return result;
        } catch (guestErr) {
          return thunkAPI.rejectWithValue(getError(guestErr));
        }
      }
      return thunkAPI.rejectWithValue(getError(err));
    }
  }
);

/* ✏️ UPDATE */
export const updateCartItem = createThunk<CartResponse, UpdateCartPayload>(
  "cart/updateCartItem",
  async (data, thunkAPI) => {
    try {
      if (!selectIsLoggedIn(thunkAPI.getState())) {
        return await updateGuestCart(data);
      }

      const res = await API.put<CartResponse>("/cart/update", data);
      return res.data;
    } catch (err) {
      if (isAuthError(err)) {
        try {
          return await updateGuestCart(data);
        } catch (guestErr) {
          return thunkAPI.rejectWithValue(getError(guestErr));
        }
      }
      return thunkAPI.rejectWithValue(getError(err));
    }
  }
);

/* ❌ REMOVE */
export const removeCartItem = createThunk<CartResponse, number | string>(
  "cart/removeCartItem",
  async (productId, thunkAPI) => {
    try {
      if (!selectIsLoggedIn(thunkAPI.getState())) {
        return await removeFromGuestCart(productId);
      }

      const res = await API.delete<CartResponse>(`/cart/remove/${productId}`);
      return res.data;
    } catch (err) {
      if (isAuthError(err)) {
        try {
          return await removeFromGuestCart(productId);
        } catch (guestErr) {
          return thunkAPI.rejectWithValue(getError(guestErr));
        }
      }
      return thunkAPI.rejectWithValue(getError(err));
    }
  }
);

/* 🧹 CLEAR (active cart only — saved-for-later items stay) */
export const clearCart = createThunk<CartResponse, void>(
  "cart/clearCart",
  async (_, thunkAPI) => {
    try {
      if (!selectIsLoggedIn(thunkAPI.getState())) {
        await clearGuestItems();
        return { cart: EMPTY_CART };
      }

      const res = await API.delete<CartResponse>("/cart/clear");
      return res.data;
    } catch (err) {
      if (isAuthError(err)) {
        await clearGuestItems();
        return { cart: EMPTY_CART };
      }
      return thunkAPI.rejectWithValue(getError(err));
    }
  }
);

/* 🔖 SAVE FOR LATER (login required) */
export const saveForLater = createThunk<CartResponse, number | string>(
  "cart/saveForLater",
  async (productId, thunkAPI) => {
    try {
      if (!selectIsLoggedIn(thunkAPI.getState())) {
        return thunkAPI.rejectWithValue(LOGIN_REQUIRED);
      }

      const res = await API.patch<CartResponse>(`/cart/save-for-later/${productId}`);
      return res.data;
    } catch (err) {
      if (isAuthError(err)) return thunkAPI.rejectWithValue(LOGIN_REQUIRED);
      return thunkAPI.rejectWithValue(getError(err));
    }
  }
);

/* 🛒 MOVE TO CART (from Saved for later) */
export const moveToCart = createThunk<CartResponse, number | string>(
  "cart/moveToCart",
  async (productId, thunkAPI) => {
    try {
      if (!selectIsLoggedIn(thunkAPI.getState())) {
        return thunkAPI.rejectWithValue(LOGIN_REQUIRED);
      }

      const res = await API.patch<CartResponse>(`/cart/move-to-cart/${productId}`);
      return res.data;
    } catch (err) {
      if (isAuthError(err)) return thunkAPI.rejectWithValue(LOGIN_REQUIRED);
      return thunkAPI.rejectWithValue(getError(err));
    }
  }
);

/* ♡ MOVE TO WISHLIST (login required) */
export const moveToWishlist = createThunk<CartResponse, number | string>(
  "cart/moveToWishlist",
  async (productId, thunkAPI) => {
    try {
      if (!selectIsLoggedIn(thunkAPI.getState())) {
        return thunkAPI.rejectWithValue(LOGIN_REQUIRED);
      }

      const res = await API.post<CartResponse>(`/cart/move-to-wishlist/${productId}`);
      // Wishlist slice keeps its own copy of the list — refresh it.
      thunkAPI.dispatch(fetchWishlist() as any);
      return res.data;
    } catch (err) {
      if (isAuthError(err)) return thunkAPI.rejectWithValue(LOGIN_REQUIRED);
      return thunkAPI.rejectWithValue(getError(err));
    }
  }
);

/* 🔁 BUY AGAIN */
export const buyAgainOrder = createThunk<BuyAgainResponse, number | string>(
  "cart/buyAgainOrder",
  async (orderId, thunkAPI) => {
    try {
      const res = await API.post<BuyAgainResponse>(`/orders/${orderId}/buy-again`);
      return res.data; // { success, message, addedCount, unavailable, cart }
    } catch (err) {
      if (isAuthError(err)) return thunkAPI.rejectWithValue(LOGIN_REQUIRED);
      return thunkAPI.rejectWithValue(getError(err));
    }
  }
);

// ============================================================
// SLICE
// ============================================================
export interface CartState {
  cart: Cart;
  loading: boolean;
  error: RejectError | string | null;
  buyAgainLoading: boolean;
}

const initialState: CartState = {
  cart: EMPTY_CART,
  loading: false,
  error: null,
  buyAgainLoading: false,
};

// Same handling for every thunk that returns { cart }.
const applyCart = (state: CartState, action: PayloadAction<CartResponse>) => {
  if (action.payload?.cart) {
    state.cart = action.payload.cart;
  }
};

const cartSlice = createSlice({
  name: "cart",
  initialState,

  reducers: {
    // Dispatch this on logout so the previous user's cart isn't
    // left in the store.
    resetCart: (state) => {
      state.cart = EMPTY_CART;
      state.error = null;
    },
  },

  extraReducers: (builder) => {
    builder
      .addCase(fetchCart.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchCart.fulfilled, (state, action) => {
        state.loading = false;
        state.cart = action.payload || EMPTY_CART;
      })
      .addCase(fetchCart.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload ?? null;
      })

      .addCase(addToCart.fulfilled, applyCart)
      .addCase(updateCartItem.fulfilled, applyCart)
      .addCase(removeCartItem.fulfilled, applyCart)
      .addCase(clearCart.fulfilled, applyCart)
      .addCase(saveForLater.fulfilled, applyCart)
      .addCase(moveToCart.fulfilled, applyCart)
      .addCase(moveToWishlist.fulfilled, applyCart)

      .addCase(buyAgainOrder.pending, (state) => {
        state.buyAgainLoading = true;
      })
      .addCase(buyAgainOrder.fulfilled, (state, action) => {
        state.buyAgainLoading = false;
        applyCart(state, action);
      })
      .addCase(buyAgainOrder.rejected, (state, action) => {
        state.buyAgainLoading = false;
        state.error = action.payload ?? null;
      });
  },
});

export const { resetCart } = cartSlice.actions;
export default cartSlice.reducer;
