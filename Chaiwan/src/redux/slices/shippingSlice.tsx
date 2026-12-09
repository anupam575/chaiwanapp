import {
  createSlice,
  PayloadAction,
} from '@reduxjs/toolkit';

/* =========================================================
   TYPES
========================================================= */

type PaymentType = 'payment' | 'cod';

interface ShippingState {
  selectedAddressId: string;
  paymentType: PaymentType;
}

interface SaveShippingSelectionPayload {
  selectedAddressId: string;
  paymentType: PaymentType;
}

/* =========================================================
   INITIAL STATE
========================================================= */

const initialState: ShippingState = {
  selectedAddressId: '',
  paymentType: 'payment',
};

/* =========================================================
   SLICE
========================================================= */

const shippingSlice = createSlice({
  name: 'shipping',

  initialState,

  reducers: {
    /* =====================================================
       SAVE SHIPPING SELECTION
    ===================================================== */

    saveShippingSelection: (
      state,
      action: PayloadAction<
        SaveShippingSelectionPayload
      >
    ) => {
      state.selectedAddressId =
        action.payload.selectedAddressId;

      state.paymentType =
        action.payload.paymentType;
    },

    /* =====================================================
       CLEAR SHIPPING SELECTION
    ===================================================== */

    clearShippingSelection: (state) => {
      state.selectedAddressId = '';
      state.paymentType = 'payment';
    },
  },
});

/* =========================================================
   ACTIONS
========================================================= */

export const {
  saveShippingSelection,
  clearShippingSelection,
} = shippingSlice.actions;

/* =========================================================
   REDUCER
========================================================= */

export default shippingSlice.reducer;