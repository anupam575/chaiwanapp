import {
  createAsyncThunk,
  createSlice,
} from '@reduxjs/toolkit';

import API from '../../utils/axiosInstance';

/* =========================================================
   TYPES
========================================================= */

export interface Suggestion {
  id?: string;
  _id?: string;
  productName?: string;

  [key: string]: unknown;
}

export interface SuggestionsState {
  list: Suggestion[];
  loading: boolean;
  error: string | null;
}

/* =========================================================
   ASYNC THUNK
   GET /product/suggestions
========================================================= */

export const fetchSuggestions = createAsyncThunk<
  Suggestion[],
  string,
  { rejectValue: string }
>(
  'suggestions/fetch',
  async (keyword, { rejectWithValue }) => {
    try {
      const trimmedKeyword = keyword?.trim();

      /* Empty keyword */
      if (!trimmedKeyword) {
        return [];
      }

      const { data } = await API.get(
        `/product/suggestions?keyword=${encodeURIComponent(
          trimmedKeyword
        )}`
      );

      return data?.suggestions || [];
    } catch (error: any) {
      console.error(
        'FETCH_SUGGESTIONS_ERROR:',
        error
      );

      return rejectWithValue(
        error?.response?.data?.message ||
          'Failed to fetch suggestions'
      );
    }
  }
);

/* =========================================================
   INITIAL STATE
========================================================= */

const initialState: SuggestionsState = {
  list: [],
  loading: false,
  error: null,
};

/* =========================================================
   SLICE
========================================================= */

const suggestionsSlice = createSlice({
  name: 'suggestions',

  initialState,

  reducers: {
    /* ---------------- CLEAR ---------------- */

    clearSuggestions: (state) => {
      state.list = [];
      state.loading = false;
      state.error = null;
    },
  },

  extraReducers: (builder) => {
    builder

      /* =====================================================
         PENDING
      ===================================================== */

      .addCase(
        fetchSuggestions.pending,
        (state) => {
          state.loading = true;
          state.error = null;
        }
      )

      /* =====================================================
         FULFILLED
      ===================================================== */

      .addCase(
        fetchSuggestions.fulfilled,
        (state, action) => {
          state.loading = false;
          state.list = action.payload || [];
          state.error = null;
        }
      )

      /* =====================================================
         REJECTED
      ===================================================== */

      .addCase(
        fetchSuggestions.rejected,
        (state, action) => {
          state.loading = false;

          // पुराने suggestions हटाएँ
          state.list = [];

          state.error =
            action.payload ||
            'Something went wrong';
        }
      );
  },
});

/* =========================================================
   ACTIONS
========================================================= */

export const {
  clearSuggestions,
} = suggestionsSlice.actions;

/* =========================================================
   REDUCER
========================================================= */

export default suggestionsSlice.reducer;