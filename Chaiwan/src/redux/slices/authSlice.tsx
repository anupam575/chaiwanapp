import {
  createAsyncThunk,
  createSlice,
} from '@reduxjs/toolkit';

import API from '../../utils/axiosInstance';

/* =========================================================
   TYPES
========================================================= */

export type ActorType = 'user' | 'admin' | 'partner' | null;

export interface User {
  _id?: string;
  id?: string;
  name?: string;
  email?: string;
  avatarUrl?: string;

  [key: string]: unknown;
}

export interface AuthState {
  user: User | null | undefined;
  actorType: ActorType;
  isAuthenticated: boolean;
  authChecked: boolean;
  loading: boolean;
  error: string | null;
}

interface FetchUserPayload {
  actorType: ActorType;
  actorData: User | null;
}

/* =========================================================
   FETCH CURRENT ACTOR (user/admin/partner)
   GET /me

   App start/reload par & login ke baad current actor check karega.
   Backend actorType ke hisaab se user/admin/partner mein se
   koi ek field bhejta hai — jo bhi mile usko normalize kar do.
========================================================= */

export const fetchUser = createAsyncThunk<
  FetchUserPayload,
  void,
  { rejectValue: string }
>(
  'auth/fetchUser',
  async (_, { rejectWithValue }) => {
    try {
      const { data } = await API.get('/me');

      console.log(
        '✅ /me API Response:',
        data
      );

      const actorType: ActorType = data?.actorType || null;
      const actorData: User | null = actorType
        ? data?.[actorType] || null
        : null;

      console.log(
        '✅ Actor:',
        actorType,
        actorData
      );

      return { actorType, actorData };
    } catch (error: any) {
      return rejectWithValue(
        error?.response?.data?.message ||
          'Not authenticated'
      );
    }
  }
);

/* =========================================================
   INITIAL STATE

   undefined → auth check abhi start/complete nahi hua
   null      → check complete, user logged out
   User      → logged in user (koi bhi actorType ho sakta hai)
========================================================= */

const initialState: AuthState = {
  user: undefined,

  actorType: null,        // 🔥 "user" | "admin" | "partner" | null

  isAuthenticated: false,

  authChecked: false,

  loading: false,

  error: null,
};

/* =========================================================
   SLICE
========================================================= */

const authSlice = createSlice({
  name: 'auth',

  initialState,

  reducers: {
    /* =====================================================
       LOGOUT
    ===================================================== */

    clearUser: (state) => {
      state.user = null;

      state.actorType = null;

      state.isAuthenticated = false;

      state.authChecked = true;

      state.loading = false;

      state.error = null;
    },
  },

  extraReducers: (builder) => {
    builder

      /* ===================================================
         FETCH USER - PENDING
      =================================================== */

      .addCase(
        fetchUser.pending,
        (state) => {
          state.loading = true;

          state.error = null;
        }
      )

      /* ===================================================
         FETCH USER - SUCCESS
      =================================================== */

      .addCase(
        fetchUser.fulfilled,
        (state, action) => {
          console.log(
            '✅ fetchUser fulfilled'
          );

          console.log(
            'Action Payload:',
            action.payload
          );

          const { actorType, actorData } = action.payload;

          state.user = actorData;              // user/admin/partner — jo bhi mila

          state.actorType = actorType;

          state.isAuthenticated = !!actorData;

          state.authChecked = true;

          state.loading = false;

          state.error = null;

          console.log(
            'Redux State User:',
            state.user,
            'ActorType:',
            state.actorType
          );
        }
      )

      /* ===================================================
         FETCH USER - FAILED
      =================================================== */

      .addCase(
        fetchUser.rejected,
        (state, action) => {
          state.user = null;

          state.actorType = null;

          state.isAuthenticated =
            false;

          state.authChecked = true;

          state.loading = false;

          state.error =
            action.payload ||
            'Not authenticated';
        }
      );
  },
});

/* =========================================================
   ACTIONS
========================================================= */

export const {
  clearUser,
} = authSlice.actions;

/* =========================================================
   REDUCER
========================================================= */

export default authSlice.reducer;
