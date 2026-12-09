import {
  createAsyncThunk,
  createSlice,
  PayloadAction,
} from '@reduxjs/toolkit';

import API from '../../utils/axiosInstance';

/* =========================================================
   TYPES
========================================================= */

export interface Notification {
  _id: string;
  read: boolean;

  [key: string]: unknown;
}

interface NotificationsResponse {
  notifications?: Notification[];
  unreadCount?: number;
}

interface NotificationState {
  notifications: Notification[];
  unreadCount: number;
  loading: boolean;
}

interface NotificationActionPayload {
  id: string;
  unreadCount: number;
}

/* =========================================================
   FETCH ALL NOTIFICATIONS
========================================================= */

export const fetchNotifications = createAsyncThunk<
  NotificationsResponse,
  string,
  { rejectValue: string }
>(
  'notifications/fetchAll',
  async (
    userId,
    { rejectWithValue }
  ) => {
    try {
      const { data } = await API.get(
        `/user/${userId}`
      );

      return data;
    } catch (error: any) {
      return rejectWithValue(
        error?.response?.data?.message ||
          'Failed to fetch notifications'
      );
    }
  }
);

/* =========================================================
   CLEAR ALL NOTIFICATIONS
========================================================= */

export const clearAllNotifications =
  createAsyncThunk<
    boolean,
    string,
    { rejectValue: string }
  >(
    'notifications/clearAll',
    async (
      userId,
      { rejectWithValue }
    ) => {
      try {
        await API.delete(
          `/clear/${userId}`
        );

        return true;
      } catch (error: any) {
        return rejectWithValue(
          error?.response?.data?.message ||
            'Failed to clear notifications'
        );
      }
    }
  );

/* =========================================================
   MARK ALL NOTIFICATIONS READ
========================================================= */

export const markAllNotificationsRead =
  createAsyncThunk<
    NotificationsResponse,
    string,
    { rejectValue: string }
  >(
    'notifications/markAllRead',
    async (
      userId,
      { rejectWithValue }
    ) => {
      try {
        const { data } =
          await API.put(
            `/mark-all-read/${userId}`
          );

        return data;
      } catch (error: any) {
        return rejectWithValue(
          error?.response?.data?.message ||
            'Failed to mark all notifications as read'
        );
      }
    }
  );

/* =========================================================
   DELETE NOTIFICATION
========================================================= */

export const deleteNotification =
  createAsyncThunk<
    NotificationActionPayload,
    string,
    { rejectValue: string }
  >(
    'notifications/delete',
    async (
      id,
      { rejectWithValue }
    ) => {
      try {
        const { data } =
          await API.delete(
            `/delete/${id}`
          );

        return {
          id,
          unreadCount:
            data?.unreadCount ?? 0,
        };
      } catch (error: any) {
        return rejectWithValue(
          error?.response?.data?.message ||
            'Failed to delete notification'
        );
      }
    }
  );

/* =========================================================
   MARK ONE NOTIFICATION READ
========================================================= */

export const markNotificationRead =
  createAsyncThunk<
    NotificationActionPayload,
    string,
    { rejectValue: string }
  >(
    'notifications/markRead',
    async (
      id,
      { rejectWithValue }
    ) => {
      try {
        const { data } =
          await API.put(
            `/mark-read/${id}`
          );

        return {
          id,
          unreadCount:
            data?.unreadCount ?? 0,
        };
      } catch (error: any) {
        return rejectWithValue(
          error?.response?.data?.message ||
            'Failed to mark notification as read'
        );
      }
    }
  );

/* =========================================================
   INITIAL STATE
========================================================= */

const initialState: NotificationState = {
  notifications: [],
  unreadCount: 0,
  loading: false,
};

/* =========================================================
   SLICE
========================================================= */

const notificationSlice =
  createSlice({
    name: 'notifications',

    initialState,

    reducers: {
      /* ===================================================
         RESET STATE
      =================================================== */

      resetState: (state) => {
        state.notifications = [];
        state.unreadCount = 0;
        state.loading = false;
      },

      /* ===================================================
         SOCKET: ADD NOTIFICATION
         Duplicate notification ko prevent karta hai.
      =================================================== */

      addNotification: (
        state,
        action: PayloadAction<Notification>
      ) => {
        const exists =
          state.notifications.some(
            (notification) =>
              notification._id ===
              action.payload._id
          );

        if (!exists) {
          state.notifications.unshift(
            action.payload
          );
        }
      },

      /* ===================================================
         SOCKET: SET UNREAD COUNT
      =================================================== */

      setUnreadCount: (
        state,
        action: PayloadAction<number>
      ) => {
        state.unreadCount =
          action.payload;
      },
    },

    extraReducers: (builder) => {
      builder

        /* ===============================================
           FETCH
        =============================================== */

        .addCase(
          fetchNotifications.pending,
          (state) => {
            state.loading = true;
          }
        )

        .addCase(
          fetchNotifications.fulfilled,
          (state, action) => {
            state.loading = false;

            state.notifications =
              action.payload
                ?.notifications || [];

            state.unreadCount =
              action.payload
                ?.unreadCount || 0;
          }
        )

        .addCase(
          fetchNotifications.rejected,
          (state) => {
            state.loading = false;
          }
        )

        /* ===============================================
           CLEAR ALL
        =============================================== */

        .addCase(
          clearAllNotifications.fulfilled,
          (state) => {
            state.notifications = [];
            state.unreadCount = 0;
          }
        )

        /* ===============================================
           MARK ALL READ
        =============================================== */

        .addCase(
          markAllNotificationsRead.fulfilled,
          (state, action) => {
            state.notifications =
              state.notifications.map(
                (notification) => ({
                  ...notification,
                  read: true,
                })
              );

            state.unreadCount =
              action.payload
                ?.unreadCount ?? 0;
          }
        )

        /* ===============================================
           DELETE
        =============================================== */

        .addCase(
          deleteNotification.fulfilled,
          (state, action) => {
            const {
              id,
              unreadCount,
            } = action.payload;

            state.notifications =
              state.notifications.filter(
                (notification) =>
                  notification._id !== id
              );

            state.unreadCount =
              unreadCount;
          }
        )

        /* ===============================================
           MARK ONE READ
        =============================================== */

        .addCase(
          markNotificationRead.fulfilled,
          (state, action) => {
            const {
              id,
              unreadCount,
            } = action.payload;

            const notification =
              state.notifications.find(
                (item) =>
                  item._id === id
              );

            if (notification) {
              notification.read = true;
            }

            state.unreadCount =
              unreadCount;
          }
        );
    },
  });

/* =========================================================
   ACTIONS
========================================================= */

export const {
  resetState,
  addNotification,
  setUnreadCount,
} =
  notificationSlice.actions;

/* =========================================================
   REDUCER
========================================================= */

export default notificationSlice.reducer;