import type {
  Middleware,
  UnknownAction,
} from '@reduxjs/toolkit';

/* =========================================================
   DATE KEYS
========================================================= */

const DATE_KEYS = [
  'createdAt',
  'updatedAt',
  'lastSeen',
] as const;

/* =========================================================
   NORMALIZE SINGLE DATE
========================================================= */

const normalizeDate = (
  value: unknown
): string | null => {
  if (!value) {
    return null;
  }

  // Already string → assume ISO/string date
  if (typeof value === 'string') {
    return value;
  }

  const date = new Date(
    value as string | number | Date
  );

  return Number.isNaN(date.getTime())
    ? null
    : date.toISOString();
};

/* =========================================================
   DEEP NORMALIZE
========================================================= */

const deepNormalize = (
  value: unknown
): unknown => {
  if (
    !value ||
    typeof value !== 'object'
  ) {
    return value;
  }

  /* ---------------- ARRAY ---------------- */

  if (Array.isArray(value)) {
    return value.map(
      deepNormalize
    );
  }

  /* ---------------- OBJECT ---------------- */

  const newObj: Record<
    string,
    unknown
  > = {};

  for (const [
    key,
    currentValue,
  ] of Object.entries(
    value as Record<
      string,
      unknown
    >
  )) {
    if (
      (
        DATE_KEYS as readonly string[]
      ).includes(key)
    ) {
      newObj[key] =
        normalizeDate(
          currentValue
        );
    } else {
      newObj[key] =
        deepNormalize(
          currentValue
        );
    }
  }

  return newObj;
};

/* =========================================================
   REDUX SERIALIZABLE FIX MIDDLEWARE
========================================================= */

export const serializableFixMiddleware: Middleware =
  () => (next) => (action) => {
    try {
      if (
        action &&
        typeof action === 'object' &&
        'payload' in action &&
        action.payload !==
          undefined &&
        action.payload !==
          null &&
        typeof action.payload ===
          'object'
      ) {
        const reduxAction =
          action as UnknownAction & {
            payload: unknown;
          };

        return next({
          ...reduxAction,
          payload:
            deepNormalize(
              reduxAction.payload
            ),
        });
      }

      return next(action);
    } catch (error) {
      console.error(
        '❌ serializableFixMiddleware error:',
        error
      );

      // Middleware should never break the app
      return next(action);
    }
  };