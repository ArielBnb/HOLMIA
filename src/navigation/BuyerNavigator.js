import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, Text, View } from 'react-native';
import BrowseScreen from '../screens/BrowseScreen';
import BookViewingScreen from '../screens/BookViewingScreen';
import BuyerOffersScreen from '../screens/BuyerOffersScreen';
import FavouritesScreen from '../screens/FavouritesScreen';
import FiltersScreen from '../screens/FiltersScreen';
import PropertyDetailsScreen from '../screens/PropertyDetailsScreen';
import PropertySubmissionScreen from '../screens/PropertySubmissionScreen';
import SendEnquiryScreen from '../screens/SendEnquiryScreen';
import { emptyFilters } from '../services/buyerFilters';
import { getFavourites, setFavourite } from '../services/favouriteService';
import { buyerStyles as s } from '../styles/buyerTheme';

export default function BuyerNavigator({ tab, onTab, tabBadges = {}, openRequest, onRequestHandled, visible, activityRequest, onOverlayChange }) {
  const [page, setPage] = useState(null);
  const [propertyId, setPropertyId] = useState(null);
  const [filters, setFilters] = useState(emptyFilters);
  const [search, setSearch] = useState('');
  const [quickType, setQuickType] = useState('all');
  const [enquiry, setEnquiry] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [submission, setSubmission] = useState(null);
  const [submitted, setSubmitted] = useState(null);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(new Set());
  const pending = useRef(new Set());
  const ids = new Set(rows?.map((row) => row.property_id));

  useEffect(() => {
    onOverlayChange(visible && Boolean(page));
  }, [visible, page, onOverlayChange]);

  const loadFavourites = useCallback(async () => {
    try {
      setRows(await getFavourites());
      setError('');
    } catch (failure) {
      setError(failure.message || 'Unable to load favourites.');
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(loadFavourites, 0);
    return () => clearTimeout(first);
  }, [loadFavourites]);

  async function toggle(id) {
    if (!rows || pending.current.size) return;
    pending.current.add(id);
    setBusy(new Set(pending.current));
    try {
      await setFavourite(id, !ids.has(id));
      await loadFavourites();
    } catch (failure) {
      setError(failure.message || 'Unable to update favourites.');
    } finally {
      pending.current.delete(id);
      setBusy(new Set(pending.current));
    }
  }

  useEffect(() => {
    if (!visible) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (enquiry) setEnquiry(null);
      else if (viewing) setViewing(null);
      else if (submission) setSubmission(null);
      else if (page) setPage(null);
      else if (tab !== 'Browse') onTab('Browse');
      else return false;
      return true;
    });
    return () => listener.remove();
  }, [visible, enquiry, viewing, submission, page, tab, onTab]);

  function open(id) {
    setPropertyId(id);
    setPage('details');
  }

  // Opened from outside (e.g. a listing recommended by the HOLMIA assistant).
  useEffect(() => {
    if (!openRequest) return undefined;
    const timer = setTimeout(() => {
      setEnquiry(null);
      setViewing(null);
      setSubmission(null);
      setSubmitted(null);
      setPropertyId(openRequest.id);
      setPage(openRequest.id ? 'details' : null);
      onRequestHandled();
    }, 0);
    return () => clearTimeout(timer);
  }, [openRequest, onRequestHandled]);

  return (
    <View style={[s.page, !visible && { display: 'none' }]}>
      {!!error && (
        <View style={[s.row, { paddingHorizontal: 32, paddingTop: 12 }]}>
          <Text accessibilityRole="alert" style={[s.error, { flex: 1 }]}>{error}</Text>
          <Pressable accessibilityRole="button" onPress={loadFavourites}><Text style={s.text}>Retry</Text></Pressable>
        </View>
      )}
      <View style={[s.page, (page || tab !== 'Browse') && { display: 'none' }]}>
        <BrowseScreen filters={filters} search={search} onSearch={setSearch} quickType={quickType}
          onQuickType={(type) => {
            setQuickType(type);
            if (filters.listingTypes.length) {
              setFilters({ ...filters, listingTypes: [] });
            }
          }} onFilters={() => setPage('filters')} onOpen={open}
          onFavourite={toggle} favouriteIds={ids} favouriteBusy={busy} favouritesReady={!!rows && !busy.size}
          isActive={visible && !page && tab === 'Browse'} />
      </View>
      {!page && tab === 'Favourites' && (
        <FavouritesScreen rows={rows} loading={!rows && !error} onOpen={open} onRemove={toggle} busy={busy} />
      )}
      {visible && !page && tab === 'Offers' && (
        <BuyerOffersScreen key={activityRequest?.sequence} submitted={submitted} initialKind={activityRequest?.kind} />
      )}
      {page === 'filters' && (
        <FiltersScreen filters={filters} onClose={() => setPage(null)}
          onApply={(value, { resetAll }) => {
            setFilters(value);
            if (resetAll || value.listingTypes.length) setQuickType('all');
            if (resetAll) setSearch('');
            setPage(null);
          }} />
      )}
      {page === 'details' && (
        <PropertyDetailsScreen key={propertyId} propertyId={propertyId} onBack={() => setPage(null)}
          onAction={setSubmission} onEnquiry={setEnquiry} onViewing={setViewing} onFavourite={toggle}
          saved={ids.has(propertyId)} favouriteDisabled={!rows || !!busy.size} />
      )}
      {submission && (
        <PropertySubmissionScreen property={submission} onBack={() => setSubmission(null)}
          onSubmitted={(kind) => { setSubmitted(kind); setSubmission(null); setPage(null); onTab('Offers'); }} />
      )}
      {viewing && (
        <BookViewingScreen property={viewing} onBack={() => setViewing(null)}
          onBooked={() => { setSubmitted('viewing'); setViewing(null); setPage(null); onTab('Offers'); }} />
      )}
      {!page && <BuyerTabBar tab={tab} tabBadges={tabBadges} onTab={(label) => {
        onTab(label);
        setSubmitted(null);
        if (label === 'Favourites' && !pending.current.size) loadFavourites();
      }} />}
      {enquiry && <SendEnquiryScreen property={enquiry} onBack={() => setEnquiry(null)} />}
    </View>
  );
}


export function BuyerTabBar({ tab, tabBadges, onTab }) {
  return (
    <View style={s.tabBar}>
      {['Browse', 'Favourites', 'Offers', 'Profile'].map((label) => {
        const count = Number(tabBadges[label] || 0);
        return (
          <Pressable key={label} style={s.tabItem} accessibilityRole="tab"
            accessibilityState={{ selected: tab === label }} onPress={() => onTab(label)}>
            <Text style={[s.tabLabel, tab === label && { fontWeight: '700' }]}>{label}</Text>
            {count > 0 && <Text style={s.tabCount}>{count > 9 ? '9+' : count}</Text>}
          </Pressable>
        );
      })}
    </View>
  );
}
