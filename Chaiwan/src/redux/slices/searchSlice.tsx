import {
  createSlice,
  PayloadAction,
} from '@reduxjs/toolkit';

/* =========================================================
   TYPES
========================================================= */

interface SearchState {
  keyword: string;
}

/* =========================================================
   INITIAL STATE
========================================================= */

const initialState: SearchState = {
  keyword: '',
};

/* =========================================================
   SLICE
========================================================= */

const searchSlice = createSlice({
  name: 'search',

  initialState,

  reducers: {
    /* =====================================================
       SET SEARCH KEYWORD
    ===================================================== */

    setSearchKeyword: (
      state,
      action: PayloadAction<string>
    ) => {
      state.keyword = action.payload;
    },

    /* =====================================================
       CLEAR SEARCH KEYWORD
    ===================================================== */

    clearSearchKeyword: (state) => {
      state.keyword = '';
    },
  },
});

/* =========================================================
   ACTIONS
========================================================= */

export const {
  setSearchKeyword,
  clearSearchKeyword,
} = searchSlice.actions;

/* =========================================================
   REDUCER
========================================================= */

export default searchSlice.reducer;