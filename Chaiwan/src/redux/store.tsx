import { configureStore, combineReducers } from '@reduxjs/toolkit';

// Slices
import productReducer from './slices/productSlice';
import authReducer from './slices/authSlice';
import searchReducer from './slices/searchSlice';
import shippingReducer from './slices/shippingSlice';
import suggestionsReducer from './slices/suggestionsSlice';
import cartReducer from './slices/cartSlice';
import notificationReducer from './slices/notificationSlice';
import addressReducer from './slices/addressSlice';
import wishlistReducer from './slices/wishlistSlice';

import {
  serializableFixMiddleware,
} from './middleware/serializableFixMiddleware';

/* =========================================================
   ROOT REDUCER
========================================================= */

const rootReducer = combineReducers({
  auth: authReducer,
  cart: cartReducer,
  search: searchReducer,
  shipping: shippingReducer,
  product: productReducer,
  suggestions: suggestionsReducer,
  address: addressReducer,
  wishlist: wishlistReducer,
  notifications: notificationReducer,
});

/* =========================================================
   STORE
========================================================= */

export const store = configureStore({
  reducer: rootReducer,

  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware({
      serializableCheck: {
        ignoredActions: [],
        ignoredPaths: [],
      },
    }).concat(serializableFixMiddleware),
});

/* =========================================================
   TYPES
========================================================= */

export type RootState = ReturnType<typeof rootReducer>;

export type AppDispatch = typeof store.dispatch;

export type AppStore = typeof store;