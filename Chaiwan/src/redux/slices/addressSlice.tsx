import {
  createAsyncThunk,
  createSlice,
} from '@reduxjs/toolkit';

import API from '../../utils/axiosInstance';

/* =========================================================
   TYPES
========================================================= */

export interface Address {
  _id: string;
  name?: string;
  phone?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  isDefault?: boolean;

  [key: string]: unknown;
}

export interface AddAddressPayload {
  name?: string;
  phone?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  isDefault?: boolean;

  [key: string]: unknown;
}

export interface UpdateAddressPayload {
  id: string;
  payload: AddAddressPayload;
}

interface AddressState {
  addresses: Address[];
  loading: boolean;
  error: string | null;
}

/* =========================================================
   FETCH ALL ADDRESSES
   GET /cart/address/my-addresses
========================================================= */

export const fetchAddresses = createAsyncThunk<
  Address[],
  void,
  { rejectValue: string }
>(
  'address/fetchAll',
  async (_, { rejectWithValue }) => {
    try {
      const { data } = await API.get(
        '/cart/address/my-addresses'
      );

      return data?.addresses || [];
    } catch (error: any) {
      return rejectWithValue(
        error?.response?.data?.message ||
          error?.message ||
          'Failed to fetch addresses'
      );
    }
  }
);

/* =========================================================
   ADD ADDRESS
   POST /cart/address/new
========================================================= */

export const addAddress = createAsyncThunk<
  Address,
  AddAddressPayload,
  { rejectValue: string }
>(
  'address/add',
  async (
    payload,
    { rejectWithValue }
  ) => {
    try {
      const { data } = await API.post(
        '/cart/address/new',
        payload
      );

      return data?.address;
    } catch (error: any) {
      return rejectWithValue(
        error?.response?.data?.message ||
          error?.message ||
          'Failed to add address'
      );
    }
  }
);

/* =========================================================
   UPDATE ADDRESS
   PUT /cart/address/:id
========================================================= */

export const updateAddress = createAsyncThunk<
  Address,
  UpdateAddressPayload,
  { rejectValue: string }
>(
  'address/update',
  async (
    { id, payload },
    { rejectWithValue }
  ) => {
    try {
      const { data } = await API.put(
        `/cart/address/${id}`,
        payload
      );

      return data?.address;
    } catch (error: any) {
      return rejectWithValue(
        error?.response?.data?.message ||
          error?.message ||
          'Failed to update address'
      );
    }
  }
);

/* =========================================================
   DELETE ADDRESS
   DELETE /cart/address/:id
========================================================= */

export const deleteAddress = createAsyncThunk<
  string,
  string,
  { rejectValue: string }
>(
  'address/delete',
  async (
    id,
    { rejectWithValue }
  ) => {
    try {
      await API.delete(
        `/cart/address/${id}`
      );

      return id;
    } catch (error: any) {
      return rejectWithValue(
        error?.response?.data?.message ||
          error?.message ||
          'Failed to delete address'
      );
    }
  }
);

/* =========================================================
   SET DEFAULT ADDRESS
   PUT /cart/address/:id/default
========================================================= */

export const setDefaultAddress = createAsyncThunk<
  Address,
  string,
  { rejectValue: string }
>(
  'address/default',
  async (
    id,
    { rejectWithValue }
  ) => {
    try {
      const { data } = await API.put(
        `/cart/address/${id}/default`
      );

      return data?.address;
    } catch (error: any) {
      return rejectWithValue(
        error?.response?.data?.message ||
          error?.message ||
          'Failed to set default address'
      );
    }
  }
);

/* =========================================================
   INITIAL STATE
========================================================= */

const initialState: AddressState = {
  addresses: [],
  loading: false,
  error: null,
};

/* =========================================================
   SLICE
========================================================= */

const addressSlice = createSlice({
  name: 'address',

  initialState,

  reducers: {},

  extraReducers: (builder) => {
    builder

      /* ===================================================
         FETCH
      =================================================== */

      .addCase(
        fetchAddresses.pending,
        (state) => {
          state.loading = true;
          state.error = null;
        }
      )

      .addCase(
        fetchAddresses.fulfilled,
        (state, action) => {
          state.loading = false;
          state.addresses =
            action.payload;
        }
      )

      .addCase(
        fetchAddresses.rejected,
        (state, action) => {
          state.loading = false;
          state.error =
            action.payload ||
            'Failed to fetch addresses';
        }
      )

      /* ===================================================
         ADD
      =================================================== */

      .addCase(
        addAddress.pending,
        (state) => {
          state.loading = true;
          state.error = null;
        }
      )

      .addCase(
        addAddress.fulfilled,
        (state, action) => {
          state.loading = false;
          state.addresses.push(
            action.payload
          );
        }
      )

      .addCase(
        addAddress.rejected,
        (state, action) => {
          state.loading = false;
          state.error =
            action.payload ||
            'Failed to add address';
        }
      )

      /* ===================================================
         UPDATE
      =================================================== */

      .addCase(
        updateAddress.pending,
        (state) => {
          state.loading = true;
          state.error = null;
        }
      )

      .addCase(
        updateAddress.fulfilled,
        (state, action) => {
          state.loading = false;

          state.addresses =
            state.addresses.map(
              (item) =>
                item._id ===
                action.payload._id
                  ? action.payload
                  : item
            );
        }
      )

      .addCase(
        updateAddress.rejected,
        (state, action) => {
          state.loading = false;
          state.error =
            action.payload ||
            'Failed to update address';
        }
      )

      /* ===================================================
         DELETE
      =================================================== */

      .addCase(
        deleteAddress.pending,
        (state) => {
          state.loading = true;
          state.error = null;
        }
      )

      .addCase(
        deleteAddress.fulfilled,
        (state, action) => {
          state.loading = false;

          state.addresses =
            state.addresses.filter(
              (item) =>
                item._id !==
                action.payload
            );
        }
      )

      .addCase(
        deleteAddress.rejected,
        (state, action) => {
          state.loading = false;
          state.error =
            action.payload ||
            'Failed to delete address';
        }
      )

      /* ===================================================
         SET DEFAULT
      =================================================== */

      .addCase(
        setDefaultAddress.pending,
        (state) => {
          state.loading = true;
          state.error = null;
        }
      )

      .addCase(
        setDefaultAddress.fulfilled,
        (state, action) => {
          state.loading = false;

          state.addresses =
            state.addresses.map(
              (item) => ({
                ...item,
                isDefault:
                  item._id ===
                  action.payload._id,
              })
            );
        }
      )

      .addCase(
        setDefaultAddress.rejected,
        (state, action) => {
          state.loading = false;
          state.error =
            action.payload ||
            'Failed to set default address';
        }
      );
  },
});

/* =========================================================
   REDUCER
========================================================= */

export default addressSlice.reducer;