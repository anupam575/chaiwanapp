import API from './axiosInstance';

/* =========================================================
   TYPES
========================================================= */

export interface FetchReviewsParams {
  sortBy?: string;
  star?: number;
  search?: string;
  verifiedOnly?: boolean;
  mediaOnly?: boolean;
  page?: number;
  limit?: number;
}

/**
 * React Native image picker asset shape.
 */
export interface RNImageAsset {
  uri: string;
  type?: string;
  name?: string;
}

export interface SubmitReviewPayload {
  productId: string;
  rating: number;
  comment: string;
  title?: string;
  imageFiles?: RNImageAsset[];
}

export interface ReviewIdentifier {
  productId: string;
  reviewId: string;
}

export interface DeleteReviewPayload {
  productId: string;
  reviewId: string;
}

export interface ReportReviewPayload
  extends ReviewIdentifier {
  reason: string;
}

/* =========================================================
   HELPER
   Manual query string builder
========================================================= */

function buildQueryString(
  params: Record<string, unknown>
): string {
  return Object.entries(params)
    .filter(
      ([, value]) =>
        value !== undefined &&
        value !== null &&
        value !== ''
    )
    .map(
      ([key, value]) =>
        `${encodeURIComponent(
          key
        )}=${encodeURIComponent(String(value))}`
    )
    .join('&');
}

/* =========================================================
   FETCH REVIEWS
========================================================= */

export const fetchReviews = (
  productId: string,
  params: FetchReviewsParams = {}
) => {
  const query = buildQueryString({
    productId,
    ...params,
  });

  return API.get(
    `/product/reviews?${query}`
  );
};

/* =========================================================
   FETCH REVIEW STATS
========================================================= */

export const fetchReviewStats = (
  productId: string
) => {
  const query = buildQueryString({
    productId,
  });

  return API.get(
    `/product/reviews/stats?${query}`
  );
};

/* =========================================================
   SUBMIT REVIEW
   PUT /product/review
========================================================= */

export const submitReview = ({
  productId,
  rating,
  comment,
  title = '',
  imageFiles = [],
}: SubmitReviewPayload) => {
  const formData = new FormData();

  formData.append(
    'productId',
    productId
  );

  formData.append(
    'rating',
    String(rating)
  );

  formData.append(
    'comment',
    comment
  );

  formData.append(
    'title',
    title
  );

  imageFiles.forEach(
    (asset, index) => {
      formData.append(
        'images',
        {
          uri: asset.uri,
          type:
            asset.type ||
            'image/jpeg',
          name:
            asset.name ||
            `photo_${index}.jpg`,
        } as unknown as Blob
      );
    }
  );

  return API.put(
    '/product/review',
    formData
  );
};

/* =========================================================
   DELETE REVIEW
========================================================= */

export const deleteReviewById = ({
  productId,
  reviewId,
}: DeleteReviewPayload) => {
  const query = buildQueryString({
    productId,
    id: reviewId,
  });

  return API.delete(
    `/product/review?${query}`
  );
};

/* =========================================================
   TOGGLE HELPFUL
========================================================= */

export const toggleHelpfulReviewApi = ({
  productId,
  reviewId,
}: ReviewIdentifier) => {
  return API.post(
    '/product/reviews/helpful',
    {
      productId,
      reviewId,
    }
  );
};

/* =========================================================
   REPORT REVIEW
========================================================= */

export const reportReviewApi = ({
  productId,
  reviewId,
  reason,
}: ReportReviewPayload) => {
  return API.post(
    '/product/reviews/report',
    {
      productId,
      reviewId,
      reason,
    }
  );
};

/* =========================================================
   ADMIN: UNHIDE REVIEW
========================================================= */

export const unhideReviewApi = ({
  productId,
  reviewId,
}: ReviewIdentifier) => {
  return API.post(
    '/product/reviews/unhide',
    {
      productId,
      reviewId,
    }
  );
};