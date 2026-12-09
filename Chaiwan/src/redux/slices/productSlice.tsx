import {
  createAsyncThunk,
  createSlice,
} from '@reduxjs/toolkit';

import API from '../../utils/axiosInstance';

/* =========================================================
   TYPES
========================================================= */

export interface Product {
  _id: string;
  productName?: string;

  [key: string]: unknown;
}

interface ProductState {
  product: Product | null;
  loading: boolean;
  error: string | null;
}

/* =========================================================
   INITIAL STATE
========================================================= */

const initialState: ProductState = {
  product: null,
  loading: false,
  error: null,
};

/* =========================================================
   FETCH SINGLE PRODUCT
   GET /product/:productId
========================================================= */

export const fetchProduct = createAsyncThunk<
  Product | null,
  string,
  { rejectValue: string }
>(
  'product/fetchProduct',
  async (
    productId,
    { rejectWithValue }
  ) => {
    try {
      const { data } = await API.get(
        `/product/${productId}`
      );

      return (
        data?.dog ||
        data?.product ||
        null
      );
    } catch (error: any) {
      return rejectWithValue(
        error?.response?.data?.message ||
          error?.message ||
          'Failed to fetch product'
      );
    }
  }
);

/* =========================================================
   SLICE
========================================================= */

const productSlice = createSlice({
  name: 'product',

  initialState,

  reducers: {
    /* -----------------------------------------------
       CLEAR PRODUCT
    ------------------------------------------------ */

    clearProduct: (state) => {
      state.product = null;
      state.loading = false;
      state.error = null;
    },
  },

  extraReducers: (builder) => {
    builder

      /* =================================================
         PENDING
      ================================================= */

      .addCase(
        fetchProduct.pending,
        (state) => {
          state.loading = true;
          state.error = null;
        }
      )

      /* =================================================
         FULFILLED
      ================================================= */

      .addCase(
        fetchProduct.fulfilled,
        (state, action) => {
          state.loading = false;
          state.product =
            action.payload;
        }
      )

      /* =================================================
         REJECTED
      ================================================= */

      .addCase(
        fetchProduct.rejected,
        (state, action) => {
          state.loading = false;

          state.error =
            action.payload ||
            'Failed to fetch product';
        }
      );
  },
});

/* =========================================================
   ACTION
========================================================= */

export const {
  clearProduct,
} = productSlice.actions;

/* =========================================================
   REDUCER
========================================================= */

export default productSlice.reducer;