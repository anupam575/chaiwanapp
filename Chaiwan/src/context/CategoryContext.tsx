import React, { createContext, useContext, useMemo, useState } from "react";

/**
 * Selected category ka slug share karta hai:
 *  - Panel (category chips)      -> setSlug("tea")
 *  - CategorySection "View All"  -> setSlug(category.slug)
 *  - Tabs layout overlay         -> slug ho to <CategoryProducts slug={slug} /> dikhata hai
 *  - Bottom tab press            -> setSlug(null) (selection hat jata hai)
 */
const CategoryContext = createContext(undefined);

export function CategoryProvider({ children }) {
  const [slug, setSlug] = useState(null);

  const value = useMemo(
    () => ({
      slug,
      setSlug,
      clearSlug: () => setSlug(null),
    }),
    [slug],
  );

  return (
    <CategoryContext.Provider value={value}>{children}</CategoryContext.Provider>
  );
}

export function useCategory() {
  const context = useContext(CategoryContext);

  if (!context) {
    throw new Error("useCategory must be used inside <CategoryProvider>");
  }

  return context;
}

export default CategoryContext;