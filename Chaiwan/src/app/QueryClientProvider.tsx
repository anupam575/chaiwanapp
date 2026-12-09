import React, { ReactNode } from 'react';
import {
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';

/* =========================================================
   QUERY CLIENT
========================================================= */

const queryClient = new QueryClient();

/* =========================================================
   TYPES
========================================================= */

interface QueryProviderProps {
  children: ReactNode;
}

/* =========================================================
   PROVIDER
========================================================= */

export default function QueryProvider({
  children,
}: QueryProviderProps) {
  return React.createElement(
    QueryClientProvider,
    {
      client: queryClient,
    },
    children
  );
}