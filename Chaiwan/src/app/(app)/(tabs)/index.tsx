import { ScrollView } from 'react-native';

import Middle from "../../../components/section/Middle";
import HomeCategories from "../../../components/section/HomeCategories";
import HomeProducts from '../../../components/section/CategorySection';

export default function HomeScreen() {
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: '#fff' }}
      contentContainerStyle={{ paddingBottom: 24 }}
    >
      <Middle />
      <HomeCategories />
      <HomeProducts />
    </ScrollView>
  );
}