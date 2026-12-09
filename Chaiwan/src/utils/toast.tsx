import { Platform, ToastAndroid, Alert } from "react-native";

const show = (message: string) => {
  if (Platform.OS === "android") {
    ToastAndroid.show(message, ToastAndroid.SHORT);
  } else {
    // iOS me native toast nahi hota, isliye Alert
    Alert.alert(message);
  }
};

const toast = {
  success: (message: string) => show(message),
  error: (message: string) => show(message),
};

export default toast;