import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Image,
  ScrollView,
  Modal,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { useSelector } from 'react-redux';
import Toast from 'react-native-toast-message';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { Feather, MaterialIcons } from '@expo/vector-icons';

import {
  fetchReviews,
  fetchReviewStats,
  submitReview,
  deleteReviewById,
  toggleHelpfulReviewApi,
  reportReviewApi,
} from '../../utils/reviewApi';

const MAX_IMAGES = 6;
const PAGE_SIZE = 6;

const BACKEND_BASE_URL = process.env.EXPO_PUBLIC_BACKEND_URL || 'http://localhost:4000';

// Chai-Wan logo palette: white + black + gold (brand* naam purane hain, ab gold hain)
const C = {
  brand: '#c2912a',
  brandDark: '#9a7019',
  brandSoft: '#fbf4e3',
  brandBorder: '#ecd9a8',
  black: '#111111',
  star: '#f5a623',
  starEmpty: '#ddd7c8',
  ink: '#16140f',
  text: '#403c33',
  muted: '#756f62',
  faint: '#a39c8c',
  line: '#f3f0e9',
  border: '#ebe7df',
  bg: '#fbfaf6',
  rose: '#e11d48',
  roseSoft: '#fff1f2',
};

function resolveMediaUrl(pathOrUrl?: string) {
  if (!pathOrUrl) return '';
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const path = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${BACKEND_BASE_URL}${path}`;
}

function formatDate(value?: string) {
  if (!value) return 'Recently';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Recently';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(date.getDate()).padStart(2, '0')} ${months[date.getMonth()]} ${date.getFullYear()}`;
}

function ratingLabel(value: number) {
  return ({ 1: 'Very poor', 2: 'Poor', 3: 'Average', 4: 'Good', 5: 'Excellent' } as any)[value] || 'Tap a star to rate';
}

const SORT_OPTIONS_FALLBACK = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'highest', label: 'Highest rated' },
  { value: 'lowest', label: 'Lowest rated' },
  { value: 'helpful', label: 'Most helpful' },
];

interface ReviewSectionProps {
  initialReviews?: any[];
  initialRating?: number;
  initialTotal?: number;
  onUpdateSummary: (average: number, total: number) => void;
}

export default function ReviewSection({
  initialReviews = [],
  initialRating = 0,
  initialTotal = 0,
  onUpdateSummary,
}: ReviewSectionProps) {
  const user = useSelector((state: any) => state.auth.user);
  const product = useSelector((state: any) => state.product.product);
  const productId = product?.id;

  const [reviews, setReviews] = useState<any[]>(initialReviews);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState('');
  const [comment, setComment] = useState('');
  const [imageFiles, setImageFiles] = useState<{ uri: string; name: string; type: string }[]>([]);

  const [showConfirm, setShowConfirm] = useState(false);
  const [reviewToDelete, setReviewToDelete] = useState<string | number | null>(null);

  const [averageRating, setAverageRating] = useState(initialRating);
  const [totalReviews, setTotalReviews] = useState(initialTotal);
  const [breakdown, setBreakdown] = useState<any>({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
  const [verifiedCount, setVerifiedCount] = useState(0);

  const [search, setSearch] = useState('');
  const [starFilter, setStarFilter] = useState('all');
  const [sortBy, setSortBy] = useState('newest');
  const [sortOptions, setSortOptions] = useState(SORT_OPTIONS_FALLBACK);
  const [sortPickerOpen, setSortPickerOpen] = useState(false);

  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [mediaOnly, setMediaOnly] = useState(false);

  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [totalMatching, setTotalMatching] = useState(0);

  const [reportingId, setReportingId] = useState<string | number | null>(null);
  const [quickNotice, setQuickNotice] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');

  const currentUserId = user?.id?.toString();
  const roleValue = user?.role;
  const normalizedRole =
    typeof roleValue === 'object' && roleValue ? (roleValue.role_key || roleValue.name || '').toLowerCase() : String(roleValue || '').toLowerCase();
  const isAdmin = normalizedRole === 'admin';

  const summaryRef = useRef(onUpdateSummary);
  useEffect(() => {
    summaryRef.current = onUpdateSummary;
  }, [onUpdateSummary]);

  /* =======================================================
     DATA LOADING — filters/sort/search/pagination sab backend
     ko bhejte hain, client pe kuch filter nahi hota
  ======================================================= */
  const loadReviews = useCallback(
    async (pid: any, pageNum: number, append: boolean) => {
      if (!pid) return;
      const { data } = await fetchReviews(pid, {
        sortBy,
        star: starFilter,
        search,
        verifiedOnly,
        mediaOnly,
        page: pageNum,
        limit: PAGE_SIZE,
      });
      if (data?.success) {
        setReviews((prev) => (append ? [...prev, ...(data.reviews || [])] : data.reviews || []));
        setHasMore(Boolean(data.hasMore));
        setTotalMatching(data.totalMatching || 0);
        setPage(data.page || pageNum);
        if (Array.isArray(data.sortOptions) && data.sortOptions.length > 0) {
          setSortOptions(data.sortOptions);
        }
      }
    },
    [sortBy, starFilter, search, verifiedOnly, mediaOnly]
  );

  const loadStats = useCallback(async (pid: any) => {
    if (!pid) return;
    const { data } = await fetchReviewStats(pid);
    if (data?.success) {
      setAverageRating(data.average || 0);
      setTotalReviews(data.total || 0);
      setBreakdown(data.breakdown || { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
      setVerifiedCount(data.verifiedCount || 0);
      summaryRef.current?.(data.average || 0, data.total || 0);
    }
  }, []);

  const loadAll = useCallback(
    async (pid: any) => {
      setLoading(true);
      try {
        await Promise.all([loadReviews(pid, 1, false), loadStats(pid)]);
      } catch {
        Toast.show({ type: 'error', text1: 'Failed to load reviews' });
      } finally {
        setLoading(false);
      }
    },
    [loadReviews, loadStats]
  );

  const loadMore = async () => {
    if (!productId || loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      await loadReviews(productId, page + 1, true);
    } catch {
      Toast.show({ type: 'error', text1: 'Failed to load more reviews' });
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (productId) loadAll(productId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId, sortBy, starFilter, search, verifiedOnly, mediaOnly]);

  /* =======================================================
     IMAGE PICKER — expo-image-picker se photos select karna
  ======================================================= */
  const handlePickImages = async () => {
    if (imageFiles.length >= MAX_IMAGES) {
      Toast.show({ type: 'info', text1: `You can attach up to ${MAX_IMAGES} photos` });
      return;
    }

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Toast.show({ type: 'error', text1: 'Photo library permission is required' });
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
      quality: 0.8,
      selectionLimit: MAX_IMAGES - imageFiles.length,
    });

    if (!result.canceled) {
      const picked = result.assets.map((asset, index) => ({
        uri: asset.uri,
        name: asset.fileName || `review-photo-${Date.now()}-${index}.jpg`,
        type: asset.mimeType || 'image/jpeg',
      }));
      setImageFiles((prev) => [...prev, ...picked].slice(0, MAX_IMAGES));
    }
  };

  const removeImage = (index: number) => {
    setImageFiles((prev) => prev.filter((_, i) => i !== index));
  };

  /* =======================================================
     SUBMIT / DELETE
  ======================================================= */
  const handleSubmit = async () => {
    if (!rating || comment.trim().length < 10) {
      Toast.show({ type: 'info', text1: 'Please select a rating and write at least 10 characters' });
      return;
    }
    setSubmitting(true);
    try {
      const { data } = await submitReview({
        productId,
        rating,
        title: title.trim(),
        comment: comment.trim(),
        imageFiles,
      });
      if (data?.success) {
        Toast.show({ type: 'success', text1: 'Review submitted successfully' });
        setRating(0);
        setTitle('');
        setComment('');
        setImageFiles([]);
        setFormOpen(false);
        await loadAll(productId);
      } else {
        Toast.show({ type: 'error', text1: data?.message || 'Failed to submit review' });
      }
    } catch (error: any) {
      Toast.show({ type: 'error', text1: error?.response?.data?.message || 'Failed to submit review' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!reviewToDelete) return;
    setLoading(true);
    try {
      const { data } = await deleteReviewById({ productId, reviewId: reviewToDelete });
      if (data?.success) {
        Toast.show({ type: 'success', text1: 'Review deleted successfully' });
        await loadAll(productId);
      }
    } catch {
      Toast.show({ type: 'error', text1: 'Failed to delete review' });
    } finally {
      setReviewToDelete(null);
      setShowConfirm(false);
      setLoading(false);
    }
  };

  /* =======================================================
     HELPFUL / REPORT — optimistic UI update
  ======================================================= */
  const handleToggleHelpful = async (review: any) => {
    if (!user) {
      Toast.show({ type: 'info', text1: 'Sign in to mark reviews as helpful' });
      return;
    }
    const wasHelpful = review.isMarkedHelpfulByMe;
    setReviews((prev) =>
      prev.map((r) =>
        r.id === review.id
          ? { ...r, isMarkedHelpfulByMe: !wasHelpful, helpfulCount: (r.helpfulCount || 0) + (wasHelpful ? -1 : 1) }
          : r
      )
    );
    try {
      const { data } = await toggleHelpfulReviewApi({ productId, reviewId: review.id });
      if (!data?.success) throw new Error();
    } catch {
      Toast.show({ type: 'error', text1: 'Could not update helpful vote' });
      setReviews((prev) =>
        prev.map((r) =>
          r.id === review.id
            ? { ...r, isMarkedHelpfulByMe: wasHelpful, helpfulCount: (r.helpfulCount || 0) + (wasHelpful ? 1 : -1) }
            : r
        )
      );
    }
  };

  const handleReport = async (review: any) => {
    if (!user) {
      Toast.show({ type: 'info', text1: 'Sign in to report a review' });
      return;
    }
    setReportingId(review.id);
    try {
      const { data } = await reportReviewApi({
        productId,
        reviewId: review.id,
        reason: 'Inappropriate or unhelpful content',
      });
      if (data?.success) {
        setQuickNotice('Thanks. This review has been flagged for moderation.');
        setReviews((prev) => prev.map((r) => (r.id === review.id ? { ...r, isReportedByMe: true } : r)));
      } else {
        Toast.show({ type: 'info', text1: data?.message || 'Could not submit report' });
      }
    } catch (error: any) {
      Toast.show({ type: 'error', text1: error?.response?.data?.message || 'Could not submit report' });
    } finally {
      setReportingId(null);
    }
  };

  const handleShareReview = async (review: any) => {
    const link = `${BACKEND_BASE_URL}/product/${productId}#review-${review.id}`;
    try {
      await Clipboard.setStringAsync(link);
      setQuickNotice('Review link copied to clipboard.');
    } catch {
      setQuickNotice('Unable to copy the review link.');
    }
  };

  const clearAllFilters = () => {
    setSearch('');
    setStarFilter('all');
    setVerifiedOnly(false);
    setMediaOnly(false);
  };

  if (!productId) {
    return (
      <View style={styles.loadingCard}>
        <ActivityIndicator color={C.brand} />
        <Text style={styles.loadingCardText}>Loading product information...</Text>
      </View>
    );
  }

  const positive = totalReviews ? Math.round((((breakdown[4] || 0) + (breakdown[5] || 0)) * 100) / totalReviews) : 0;
  const currentSortLabel = sortOptions.find((o) => o.value === sortBy)?.label || 'Sort';
  const hasActiveFilters = !!search || starFilter !== 'all' || verifiedOnly || mediaOnly;
  const canSubmit = !submitting && !!rating && comment.trim().length >= 10;

  return (
    <View style={styles.section}>
      {/* HEADER */}
      <View style={styles.titleRow}>
        <View style={styles.titleAccent} />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Ratings & Reviews</Text>
          <Text style={styles.subtitle}>Real feedback from customers who bought this product</Text>
        </View>
      </View>

      {/* SUMMARY CARD */}
      <View style={styles.summaryCard}>
        <View style={styles.summaryLeft}>
          <Text style={styles.summaryScore}>{averageRating.toFixed(1)}</Text>
          <Stars value={averageRating} size={16} />
          <Text style={styles.summaryCount}>
            {totalReviews} review{totalReviews === 1 ? '' : 's'}
          </Text>
        </View>

        <View style={styles.summaryDivider} />

        <View style={styles.summaryRight}>
          {[5, 4, 3, 2, 1].map((star) => {
            const count = breakdown[star] || 0;
            const percent = totalReviews ? (count * 100) / totalReviews : 0;
            const active = Number(starFilter) === star;
            return (
              <TouchableOpacity
                key={star}
                activeOpacity={0.7}
                onPress={() => setStarFilter(active ? 'all' : String(star))}
                style={[styles.barRow, active && styles.barRowActive]}
                accessibilityLabel={`Filter ${star} star reviews`}
              >
                <Text style={styles.barLabel}>{star}</Text>
                <MaterialIcons name="star" size={12} color={C.star} />
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { width: `${percent}%` }]} />
                </View>
                <Text style={styles.barCount}>{count}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* TRUST PILLS */}
      <View style={styles.pillsRow}>
        <View style={styles.statPill}>
          <MaterialIcons name="thumb-up" size={15} color={C.brand} />
          <Text style={styles.statPillValue}>{positive}%</Text>
          <Text style={styles.statPillLabel}>Positive</Text>
        </View>
        <View style={styles.statPill}>
          <MaterialIcons name="verified" size={16} color={C.brand} />
          <Text style={styles.statPillValue}>{verifiedCount}</Text>
          <Text style={styles.statPillLabel}>Verified buyers</Text>
        </View>
      </View>

      {/* WRITE REVIEW */}
      {user ? (
        <View style={styles.writeCard}>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => setFormOpen((v) => !v)}
            style={styles.writeHeader}
            accessibilityRole="button"
          >
            <View style={styles.writeIcon}>
              <Feather name="edit-3" size={18} color={C.brand} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.writeTitle}>Write a review</Text>
              <Text style={styles.writeSub}>Share your experience with other customers</Text>
            </View>
            <Feather name={formOpen ? 'chevron-up' : 'chevron-down'} size={20} color={C.muted} />
          </TouchableOpacity>

          {formOpen && (
            <View style={styles.form}>
              <Text style={styles.fieldLabel}>Your rating</Text>
              <View style={styles.ratingBox}>
                <InteractiveStars value={rating} onChange={setRating} />
                <View style={[styles.ratingChip, !!rating && styles.ratingChipActive]}>
                  <Text style={[styles.ratingChipText, !!rating && styles.ratingChipTextActive]}>
                    {ratingLabel(rating)}
                  </Text>
                </View>
              </View>

              <Text style={styles.fieldLabel}>
                Review title <Text style={styles.optional}>(optional)</Text>
              </Text>
              <TextInput
                value={title}
                onChangeText={setTitle}
                maxLength={100}
                placeholder="Sum up your review in a few words"
                placeholderTextColor={C.faint}
                style={styles.input}
              />

              <View style={styles.fieldLabelRow}>
                <Text style={styles.fieldLabelPlain}>Your review</Text>
                <Text style={[styles.charCount, comment.length > 0 && comment.trim().length < 10 && { color: C.rose }]}>
                  {comment.length}/500
                </Text>
              </View>
              <TextInput
                value={comment}
                onChangeText={setComment}
                maxLength={500}
                multiline
                numberOfLines={5}
                placeholder="What did you like or dislike about this product?"
                placeholderTextColor={C.faint}
                style={[styles.input, styles.textArea]}
              />

              <Text style={styles.fieldLabel}>
                Add photos <Text style={styles.optional}>(optional, up to {MAX_IMAGES})</Text>
              </Text>
              <View style={styles.photoRow}>
                {imageFiles.map((img, index) => (
                  <View key={img.uri} style={styles.photoThumbWrap}>
                    <Image source={{ uri: img.uri }} style={styles.photoThumb} />
                    <TouchableOpacity
                      onPress={() => removeImage(index)}
                      style={styles.photoRemoveBtn}
                      accessibilityLabel="Remove photo"
                    >
                      <Feather name="x" size={12} color="#fff" />
                    </TouchableOpacity>
                  </View>
                ))}
                {imageFiles.length < MAX_IMAGES && (
                  <TouchableOpacity onPress={handlePickImages} style={styles.photoAddBtn} activeOpacity={0.7}>
                    <Feather name="camera" size={20} color={C.muted} />
                    <Text style={styles.photoAddText}>Add</Text>
                  </TouchableOpacity>
                )}
              </View>

              <View style={styles.hintRow}>
                <Feather name="info" size={12} color={C.faint} />
                <Text style={styles.formHint}>Minimum 10 characters. Avoid sharing private information.</Text>
              </View>

              <TouchableOpacity
                onPress={handleSubmit}
                disabled={!canSubmit}
                activeOpacity={0.85}
                style={[styles.submitButton, !canSubmit && styles.submitButtonDisabled]}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color={C.brand} />
                ) : (
                  <Feather name="send" size={16} color={canSubmit ? C.brand : C.faint} />
                )}
                <Text style={[styles.submitButtonText, !canSubmit && styles.submitButtonTextDisabled]}>
                  {submitting ? 'Submitting...' : 'Submit Review'}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      ) : (
        <View style={styles.signInCard}>
          <View style={styles.signInIcon}>
            <Feather name="lock" size={20} color={C.brand} />
          </View>
          <Text style={styles.signInTitle}>Sign in to write a review</Text>
          <Text style={styles.signInSubtitle}>Only signed-in customers can submit reviews.</Text>
        </View>
      )}

      {/* LIST HEADER + FILTERS */}
      <View style={styles.listHeader}>
        <Text style={styles.listTitle}>Customer feedback</Text>
        <Text style={styles.listSubtitle}>
          Showing {reviews.length} of {totalMatching} reviews
        </Text>
      </View>

      <View style={styles.searchSortRow}>
        <View style={styles.searchBox}>
          <Feather name="search" size={16} color={C.faint} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search reviews"
            placeholderTextColor={C.faint}
            style={styles.searchInput}
            returnKeyType="search"
          />
          {!!search && (
            <TouchableOpacity onPress={() => setSearch('')} hitSlop={8}>
              <Feather name="x-circle" size={16} color={C.faint} />
            </TouchableOpacity>
          )}
        </View>
        <TouchableOpacity onPress={() => setSortPickerOpen(true)} style={styles.sortButton} activeOpacity={0.8}>
          <Feather name="sliders" size={14} color={C.text} />
          <Text style={styles.sortButtonText} numberOfLines={1}>
            {currentSortLabel}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        <QuickFilter
          active={verifiedOnly}
          onPress={() => setVerifiedOnly((v) => !v)}
          label="Verified purchase"
          icon="check-circle"
        />
        <QuickFilter active={mediaOnly} onPress={() => setMediaOnly((v) => !v)} label="With photos" icon="image" />
        {starFilter !== 'all' && (
          <QuickFilter active onPress={() => setStarFilter('all')} label={`${starFilter} star`} icon="star" closable />
        )}
        {hasActiveFilters && (
          <TouchableOpacity onPress={clearAllFilters} style={styles.clearChip}>
            <Text style={styles.clearFiltersText}>Clear all</Text>
          </TouchableOpacity>
        )}
      </ScrollView>

      {!!quickNotice && (
        <View style={styles.noticeBox}>
          <Feather name="check-circle" size={16} color={C.brand} />
          <Text style={styles.noticeText}>{quickNotice}</Text>
          <TouchableOpacity onPress={() => setQuickNotice('')} hitSlop={8}>
            <Feather name="x" size={14} color={C.faint} />
          </TouchableOpacity>
        </View>
      )}

      {/* REVIEW LIST */}
      <View style={{ marginTop: 14 }}>
        {loading ? (
          <SkeletonList />
        ) : reviews.length === 0 ? (
          <View style={styles.emptyBox}>
            <View style={styles.emptyIcon}>
              <MaterialIcons name={hasActiveFilters ? 'search-off' : 'rate-review'} size={28} color={C.brand} />
            </View>
            <Text style={styles.emptyTitle}>
              {hasActiveFilters ? 'No matching reviews found' : 'No reviews yet'}
            </Text>
            <Text style={styles.emptySub}>
              {hasActiveFilters
                ? 'Try changing or clearing your filters.'
                : 'Be the first to share your experience with this product.'}
            </Text>
            {hasActiveFilters && (
              <TouchableOpacity onPress={clearAllFilters} style={styles.emptyBtn}>
                <Text style={styles.emptyBtnText}>Clear filters</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          reviews.map((review) => {
            const reviewUserId = review.user?.id?.toString();
            const canDelete = isAdmin || reviewUserId === currentUserId;
            const reviewerName = review.user?.name || review.name || 'Anonymous';
            const reported = reportingId === review.id || review.isReportedByMe;

            return (
              <View key={review.id} style={styles.reviewCard}>
                <View style={styles.reviewTop}>
                  <Avatar user={review.user} name={reviewerName} />
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={styles.reviewerName} numberOfLines={1}>
                      {reviewerName}
                    </Text>
                    <Text style={styles.reviewDate}>
                      {formatDate(review.createdAt || review.updatedAt)}
                      {review.editedAt ? ' · edited' : ''}
                    </Text>
                  </View>
                  <View style={styles.reviewRatingChip}>
                    <Text style={styles.reviewRatingText}>{Number(review.rating || 0).toFixed(1)}</Text>
                    <MaterialIcons name="star" size={12} color={C.brand} />
                  </View>
                </View>

                {review.verifiedPurchase && (
                  <View style={styles.verifiedBadge}>
                    <MaterialIcons name="verified" size={13} color={C.brand} />
                    <Text style={styles.verifiedBadgeText}>Verified purchase</Text>
                  </View>
                )}

                {!!review.title && <Text style={styles.reviewTitle}>{review.title}</Text>}
                <Text style={styles.reviewComment}>{review.comment}</Text>

                <ReviewMedia review={review} onOpen={setPreviewUrl} />

                <View style={styles.actionsRow}>
                  <TouchableOpacity
                    onPress={() => handleToggleHelpful(review)}
                    activeOpacity={0.8}
                    style={[styles.helpfulBtn, review.isMarkedHelpfulByMe && styles.helpfulBtnActive]}
                  >
                    <Feather name="thumbs-up" size={13} color={review.isMarkedHelpfulByMe ? C.brandDark : C.muted} />
                    <Text style={[styles.helpfulText, review.isMarkedHelpfulByMe && styles.helpfulTextActive]}>
                      Helpful ({review.helpfulCount || 0})
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => handleShareReview(review)}
                    style={styles.iconAction}
                    accessibilityLabel="Copy review link"
                  >
                    <Feather name="share-2" size={15} color={C.muted} />
                  </TouchableOpacity>

                  <TouchableOpacity
                    disabled={reported}
                    onPress={() => handleReport(review)}
                    style={[styles.iconAction, reported && { opacity: 0.45 }]}
                    accessibilityLabel={review.isReportedByMe ? 'Reported' : 'Report review'}
                  >
                    <Feather name="flag" size={15} color={review.isReportedByMe ? C.rose : C.muted} />
                  </TouchableOpacity>

                  {canDelete && (
                    <TouchableOpacity
                      onPress={() => {
                        setReviewToDelete(review.id);
                        setShowConfirm(true);
                      }}
                      style={[styles.iconAction, styles.deleteAction]}
                      accessibilityLabel="Delete review"
                    >
                      <Feather name="trash-2" size={15} color={C.rose} />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            );
          })
        )}
      </View>

      {!loading && hasMore && (
        <TouchableOpacity onPress={loadMore} disabled={loadingMore} style={styles.loadMoreButton} activeOpacity={0.8}>
          {loadingMore ? (
            <ActivityIndicator size="small" color={C.brand} />
          ) : (
            <>
              <Text style={styles.loadMoreText}>Load more reviews</Text>
              <Feather name="chevron-down" size={16} color={C.brandDark} />
            </>
          )}
        </TouchableOpacity>
      )}

      {/* SORT PICKER MODAL */}
      <Modal visible={sortPickerOpen} transparent animationType="fade" onRequestClose={() => setSortPickerOpen(false)}>
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setSortPickerOpen(false)}>
          <View style={styles.sortModalCard}>
            <Text style={styles.sortModalTitle}>Sort reviews by</Text>
            {sortOptions.map((opt) => {
              const selected = sortBy === opt.value;
              return (
                <TouchableOpacity
                  key={opt.value}
                  onPress={() => {
                    setSortBy(opt.value);
                    setSortPickerOpen(false);
                  }}
                  style={[styles.sortOptionRow, selected && styles.sortOptionRowActive]}
                >
                  <Text style={[styles.sortOptionText, selected && styles.sortOptionTextActive]}>{opt.label}</Text>
                  {selected && <Feather name="check" size={16} color={C.brand} />}
                </TouchableOpacity>
              );
            })}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* DELETE CONFIRMATION MODAL */}
      <Modal visible={showConfirm} transparent animationType="fade" onRequestClose={() => setShowConfirm(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.confirmCard}>
            <View style={styles.confirmIcon}>
              <Feather name="trash-2" size={22} color={C.rose} />
            </View>
            <Text style={styles.confirmTitle}>Delete review?</Text>
            <Text style={styles.confirmMessage}>This action cannot be undone.</Text>
            <View style={styles.confirmActions}>
              <TouchableOpacity
                onPress={() => {
                  setShowConfirm(false);
                  setReviewToDelete(null);
                }}
                style={styles.confirmCancelBtn}
              >
                <Text style={styles.confirmCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleDelete} style={styles.confirmDeleteBtn}>
                <Text style={styles.confirmDeleteText}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* PHOTO PREVIEW */}
      <Modal visible={!!previewUrl} transparent animationType="fade" onRequestClose={() => setPreviewUrl('')}>
        <View style={styles.previewOverlay}>
          <TouchableOpacity style={styles.previewClose} onPress={() => setPreviewUrl('')} accessibilityLabel="Close photo">
            <Feather name="x" size={22} color="#fff" />
          </TouchableOpacity>
          {!!previewUrl && <Image source={{ uri: previewUrl }} style={styles.previewImage} resizeMode="contain" />}
        </View>
      </Modal>
    </View>
  );
}

/* =========================================================
   PRESENTATIONAL SUBCOMPONENTS
========================================================= */

function QuickFilter({
  active,
  onPress,
  label,
  icon,
  closable,
}: {
  active: boolean;
  onPress: () => void;
  label: string;
  icon: keyof typeof Feather.glyphMap | 'star';
  closable?: boolean;
}) {
  const color = active ? C.brandDark : C.text;
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.8} style={[styles.filterChip, active && styles.filterChipActive]}>
      {icon === 'star' ? (
        <MaterialIcons name="star" size={14} color={active ? C.star : C.muted} />
      ) : (
        <Feather name={icon as any} size={13} color={color} />
      )}
      <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{label}</Text>
      {closable && <Feather name="x" size={12} color={color} />}
    </TouchableOpacity>
  );
}

function ReviewMedia({ review, onOpen }: { review: any; onOpen: (url: string) => void }) {
  const media = review?.images || [];
  if (!Array.isArray(media) || media.length === 0) return null;

  return (
    <View style={{ marginTop: 12 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        {media.slice(0, 6).map((img: any, index: number) => {
          const source = typeof img === 'string' ? img : img?.url;
          const fullSrc = resolveMediaUrl(source);
          if (!fullSrc) return null;
          return (
            <TouchableOpacity key={`${source}-${index}`} onPress={() => onOpen(fullSrc)} style={styles.mediaThumbWrap}>
              <Image source={{ uri: fullSrc }} style={styles.mediaThumb} />
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

function Stars({ value = 0, size = 16 }: { value?: number; size?: number }) {
  const numeric = Math.max(0, Math.min(5, Number(value || 0)));
  return (
    <View style={{ flexDirection: 'row' }} accessibilityLabel={`${numeric.toFixed(1)} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => {
        const full = numeric >= star;
        const half = !full && numeric >= star - 0.5;
        return (
          <MaterialIcons
            key={star}
            name={full ? 'star' : half ? 'star-half' : 'star-border'}
            size={size}
            color={full || half ? C.star : C.starEmpty}
          />
        );
      })}
    </View>
  );
}

function InteractiveStars({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <View style={{ flexDirection: 'row', gap: 2 }}>
      {[1, 2, 3, 4, 5].map((star) => (
        <TouchableOpacity key={star} onPress={() => onChange(star)} hitSlop={4} accessibilityLabel={`Rate ${star} star`}>
          <MaterialIcons name={value >= star ? 'star' : 'star-border'} size={38} color={value >= star ? C.star : C.starEmpty} />
        </TouchableOpacity>
      ))}
    </View>
  );
}

function Avatar({ user, name }: { user?: any; name: string }) {
  const rawSrc = user?.avatar?.url || user?.profileImage?.url || user?.image?.url;
  const src = resolveMediaUrl(rawSrc);
  const initials = String(name || 'U')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

  return src ? (
    <Image source={{ uri: src }} style={styles.avatarImage} />
  ) : (
    <View style={styles.avatarInitial}>
      <Text style={styles.avatarInitialText}>{initials || 'U'}</Text>
    </View>
  );
}

function SkeletonList() {
  return (
    <>
      {[1, 2, 3].map((item) => (
        <View key={item} style={styles.skeletonCard}>
          <View style={styles.skeletonRow}>
            <View style={styles.skeletonAvatar} />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <View style={[styles.skeletonLine, { width: '45%' }]} />
              <View style={[styles.skeletonLine, { width: '30%', marginTop: 8 }]} />
            </View>
          </View>
          <View style={[styles.skeletonLine, { width: '100%', marginTop: 14 }]} />
          <View style={[styles.skeletonLine, { width: '80%', marginTop: 8 }]} />
        </View>
      ))}
    </>
  );
}

/* =========================================================
   STYLES
========================================================= */

const styles = StyleSheet.create({
  // Ye section pehle se tab card ke andar hai, isliye bahari border/card nahi
  section: { gap: 14 },
  loadingCard: { padding: 24, alignItems: 'center', gap: 10 },
  loadingCardText: { fontSize: 13, color: C.muted },

  /* header */
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  titleAccent: { width: 4, height: 36, borderRadius: 2, backgroundColor: C.brand },
  title: { fontSize: 20, fontWeight: '800', color: C.ink },
  subtitle: { marginTop: 2, fontSize: 12, color: C.muted },

  /* summary */
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.bg,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.line,
    padding: 14,
  },
  summaryLeft: { width: 104, alignItems: 'center' },
  summaryScore: { fontSize: 40, fontWeight: '800', color: C.ink, lineHeight: 46 },
  summaryCount: { marginTop: 6, fontSize: 11, color: C.muted, fontWeight: '600' },
  summaryDivider: { width: 1, alignSelf: 'stretch', backgroundColor: C.border, marginHorizontal: 12 },
  summaryRight: { flex: 1 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, paddingHorizontal: 4, borderRadius: 8 },
  barRowActive: { backgroundColor: C.brandSoft },
  barLabel: { width: 10, fontSize: 12, fontWeight: '700', color: C.text, textAlign: 'center' },
  barTrack: { flex: 1, height: 7, borderRadius: 4, backgroundColor: C.border, overflow: 'hidden', marginLeft: 4 },
  barFill: { height: '100%', backgroundColor: C.star, borderRadius: 4 },
  barCount: { width: 24, textAlign: 'right', fontSize: 11, color: C.muted },

  pillsRow: { flexDirection: 'row', gap: 10 },
  statPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: C.brandSoft,
    borderWidth: 1,
    borderColor: C.brandBorder,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  statPillValue: { fontSize: 15, fontWeight: '800', color: C.brandDark },
  statPillLabel: { flexShrink: 1, fontSize: 11, fontWeight: '600', color: C.text },

  /* write review */
  writeCard: { borderRadius: 18, borderWidth: 1, borderColor: C.border, backgroundColor: '#fff', overflow: 'hidden' },
  writeHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  writeIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.brandSoft,
  },
  writeTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  writeSub: { marginTop: 2, fontSize: 12, color: C.muted },
  form: { paddingHorizontal: 14, paddingBottom: 16, borderTopWidth: 1, borderTopColor: C.line },
  fieldLabel: { marginTop: 16, fontSize: 12, fontWeight: '700', color: C.text },
  fieldLabelPlain: { fontSize: 12, fontWeight: '700', color: C.text },
  fieldLabelRow: { marginTop: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  optional: { fontWeight: '500', color: C.faint },
  charCount: { fontSize: 11, color: C.faint },
  ratingBox: {
    marginTop: 8,
    alignItems: 'center',
    gap: 8,
    backgroundColor: C.bg,
    borderRadius: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: C.line,
  },
  ratingChip: { borderRadius: 999, backgroundColor: C.border, paddingHorizontal: 12, paddingVertical: 4 },
  ratingChipActive: { backgroundColor: C.brandSoft },
  ratingChipText: { fontSize: 12, fontWeight: '600', color: C.muted },
  ratingChipTextActive: { color: C.brandDark },
  input: {
    marginTop: 8,
    minHeight: 46,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 14,
    color: C.ink,
    backgroundColor: '#fff',
  },
  textArea: { height: 110, paddingTop: 12, textAlignVertical: 'top' },
  photoRow: { marginTop: 8, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  photoThumbWrap: { width: 68, height: 68, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: C.border },
  photoThumb: { width: '100%', height: '100%' },
  photoRemoveBtn: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(17,17,17,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoAddBtn: {
    width: 68,
    height: 68,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: C.brandBorder,
    backgroundColor: C.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  photoAddText: { fontSize: 10, fontWeight: '600', color: C.muted },
  hintRow: { marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 6 },
  formHint: { flex: 1, fontSize: 11, color: C.faint },
  submitButton: {
    marginTop: 14,
    height: 48,
    borderRadius: 14,
    backgroundColor: C.black,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  submitButtonDisabled: { backgroundColor: C.border },
  submitButtonText: { fontSize: 14, fontWeight: '700', color: '#fff' },
  submitButtonTextDisabled: { color: C.faint },

  signInCard: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: C.brandBorder,
    borderRadius: 18,
    padding: 20,
    alignItems: 'center',
    backgroundColor: C.brandSoft,
  },
  signInIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  signInTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  signInSubtitle: { marginTop: 4, fontSize: 12, color: C.muted, textAlign: 'center' },

  /* list header + filters */
  listHeader: { marginTop: 4 },
  listTitle: { fontSize: 17, fontWeight: '800', color: C.ink },
  listSubtitle: { marginTop: 2, fontSize: 12, color: C.muted },
  searchSortRow: { flexDirection: 'row', gap: 8 },
  searchBox: {
    flex: 1,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: '#fff',
  },
  searchInput: { flex: 1, padding: 0, fontSize: 13, color: C.ink },
  sortButton: {
    height: 44,
    maxWidth: 130,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    backgroundColor: '#fff',
  },
  sortButtonText: { flexShrink: 1, fontSize: 12, fontWeight: '600', color: C.text },
  chipRow: { gap: 8, paddingRight: 4, alignItems: 'center' },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: '#fff',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  filterChipActive: { borderColor: C.brand, backgroundColor: C.brandSoft },
  filterChipText: { fontSize: 12, fontWeight: '600', color: C.text },
  filterChipTextActive: { color: C.brandDark },
  clearChip: { paddingHorizontal: 8, paddingVertical: 8 },
  clearFiltersText: { fontSize: 12, fontWeight: '700', color: C.brand },

  noticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: C.brandSoft,
    borderWidth: 1,
    borderColor: C.brandBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  noticeText: { flex: 1, fontSize: 12, color: C.text },

  /* empty */
  emptyBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: C.border,
    borderRadius: 18,
    padding: 26,
    alignItems: 'center',
    backgroundColor: C.bg,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: C.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  emptySub: { marginTop: 4, fontSize: 12, color: C.muted, textAlign: 'center', lineHeight: 18 },
  emptyBtn: {
    marginTop: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.brandBorder,
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  emptyBtnText: { fontSize: 12, fontWeight: '700', color: C.brandDark },

  /* review card */
  reviewCard: {
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 18,
    padding: 14,
    marginBottom: 12,
    backgroundColor: '#fff',
    shadowColor: '#2b2210',
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  reviewTop: { flexDirection: 'row', alignItems: 'center' },
  avatarImage: { width: 42, height: 42, borderRadius: 21, borderWidth: 1, borderColor: C.line },
  avatarInitial: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: C.black,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitialText: { color: C.brand, fontSize: 14, fontWeight: '700' },
  reviewerName: { fontSize: 14, fontWeight: '700', color: C.ink },
  reviewDate: { marginTop: 2, fontSize: 11, color: C.faint },
  reviewRatingChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: C.black,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  reviewRatingText: { fontSize: 12, fontWeight: '800', color: '#fff' },
  verifiedBadge: {
    marginTop: 10,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: C.brandSoft,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  verifiedBadgeText: { fontSize: 10, fontWeight: '700', color: C.brandDark },
  reviewTitle: { marginTop: 10, fontSize: 14, fontWeight: '700', color: C.ink },
  reviewComment: { marginTop: 6, fontSize: 13, lineHeight: 20, color: C.text },
  mediaThumbWrap: { width: 72, height: 72, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: C.line, marginRight: 8 },
  mediaThumb: { width: '100%', height: '100%' },

  actionsRow: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: C.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  helpfulBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  helpfulBtnActive: { borderColor: C.brand, backgroundColor: C.brandSoft },
  helpfulText: { fontSize: 12, fontWeight: '600', color: C.muted },
  helpfulTextActive: { color: C.brandDark },
  iconAction: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.bg,
  },
  deleteAction: { marginLeft: 'auto', backgroundColor: C.roseSoft },

  loadMoreButton: {
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.brandBorder,
    backgroundColor: C.brandSoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  loadMoreText: { fontSize: 13, fontWeight: '700', color: C.brandDark },

  /* modals */
  modalOverlay: { flex: 1, backgroundColor: 'rgba(17,17,17,0.5)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  sortModalCard: { width: '100%', maxWidth: 340, backgroundColor: '#fff', borderRadius: 18, padding: 10 },
  sortModalTitle: { fontSize: 14, fontWeight: '800', color: C.ink, padding: 10 },
  sortOptionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 13,
    borderRadius: 12,
  },
  sortOptionRowActive: { backgroundColor: C.brandSoft },
  sortOptionText: { fontSize: 14, color: C.text },
  sortOptionTextActive: { fontWeight: '700', color: C.brandDark },

  confirmCard: { width: '100%', maxWidth: 340, backgroundColor: '#fff', borderRadius: 22, padding: 22, alignItems: 'center' },
  confirmIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: C.roseSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  confirmTitle: { fontSize: 17, fontWeight: '800', color: C.ink },
  confirmMessage: { marginTop: 6, fontSize: 13, color: C.muted, textAlign: 'center' },
  confirmActions: { marginTop: 20, flexDirection: 'row', gap: 10, alignSelf: 'stretch' },
  confirmCancelBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmCancelText: { fontSize: 14, fontWeight: '600', color: C.text },
  confirmDeleteBtn: { flex: 1, height: 46, borderRadius: 12, backgroundColor: C.rose, alignItems: 'center', justifyContent: 'center' },
  confirmDeleteText: { fontSize: 14, fontWeight: '700', color: '#fff' },

  previewOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center' },
  previewImage: { width: '100%', height: '80%' },
  previewClose: {
    position: 'absolute',
    top: 48,
    right: 20,
    zIndex: 2,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* skeleton */
  skeletonCard: { borderWidth: 1, borderColor: C.line, borderRadius: 18, padding: 14, marginBottom: 12 },
  skeletonRow: { flexDirection: 'row', alignItems: 'center' },
  skeletonAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: C.line },
  skeletonLine: { height: 12, borderRadius: 6, backgroundColor: C.line },
});