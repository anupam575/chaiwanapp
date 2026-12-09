import {
  createAsyncThunk,
  createSlice,
} from '@reduxjs/toolkit';

import API from '../../utils/axiosInstance';

/* =========================================================
   TYPES
========================================================= */

export interface Category {
  _id: string;
  name?: string;
  children?: Category[];

  [key: string]: unknown;
}

interface CategoryPanelResponse {
  data?: Category[];
}

interface ChildCategoryResponse {
  parent?: Category;
  children?: Category[];
}

interface CategoryState {
  loading: boolean;
  parents: Category[];
  children: Category[];
  selectedParent: Category | null;
  error: unknown;
}

/* =========================================================
   GET PARENT CATEGORIES
   GET /category/panel
========================================================= */

export const getCategoryPanel = createAsyncThunk<
  CategoryPanelResponse,
  void,
  { rejectValue: unknown }
>(
  'category/getCategoryPanel',
  async (_, thunkAPI) => {
    try {
      const { data } = await API.get(
        '/category/panel'
      );

      return data;
    } catch (error: any) {
      return thunkAPI.rejectWithValue(
        error?.response?.data || {
          message:
            error?.message ||
            'Failed to fetch categories',
        }
      );
    }
  }
);

/* =========================================================
   GET CHILD CATEGORIES
   GET /category/parent/:parentId
========================================================= */

export const getChildCategories = createAsyncThunk<
  ChildCategoryResponse,
  string,
  { rejectValue: unknown }
>(
  'category/getChildCategories',
  async (
    parentId,
    thunkAPI
  ) => {
    try {
      const { data } = await API.get(
        `/category/parent/${parentId}`
      );

      return data;
    } catch (error: any) {
      return thunkAPI.rejectWithValue(
        error?.response?.data || {
          message:
            error?.message ||
            'Failed to fetch child categories',
        }
      );
    }
  }
);

/* =========================================================
   INITIAL STATE
========================================================= */

const initialState: CategoryState = {
  loading: false,
  parents: [],
  children: [],
  selectedParent: null,
  error: null,
};

/* =========================================================
   SLICE
========================================================= */

const categorySlice = createSlice({
  name: 'category',

  initialState,

  reducers: {
    clearCategory: (state) => {
      state.parents = [];
      state.children = [];
      state.selectedParent = null;
      state.error = null;
    },
  },

  extraReducers: (builder) => {
    builder

      /* ===================================================
         CATEGORY PANEL
      =================================================== */

      .addCase(
        getCategoryPanel.pending,
        (state) => {
          state.loading = true;
          state.error = null;
        }
      )

      .addCase(
        getCategoryPanel.fulfilled,
        (state, action) => {
          state.loading = false;

          const parents =
            action.payload?.data || [];

          state.parents = parents;

          if (parents.length > 0) {
            state.selectedParent =
              parents[0];

            state.children =
              parents[0]?.children || [];
          } else {
            state.selectedParent = null;
            state.children = [];
          }
        }
      )

      .addCase(
        getCategoryPanel.rejected,
        (state, action) => {
          state.loading = false;
          state.error = action.payload;
        }
      )

      /* ===================================================
         CHILD CATEGORIES
      =================================================== */

      .addCase(
        getChildCategories.pending,
        (state) => {
          state.loading = true;
          state.error = null;
        }
      )

      .addCase(
        getChildCategories.fulfilled,
        (state, action) => {
          state.loading = false;

          state.selectedParent =
            action.payload?.parent || null;

          state.children =
            action.payload?.children || [];
        }
      )

      .addCase(
        getChildCategories.rejected,
        (state, action) => {
          state.loading = false;
          state.error = action.payload;
        }
      );
  },
});

/* =========================================================
   ACTIONS
========================================================= */

export const {
  clearCategory,
} = categorySlice.actions;

/* =========================================================
   REDUCER
========================================================= */

export default categorySlice.reducer;