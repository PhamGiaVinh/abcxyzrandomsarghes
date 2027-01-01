import { useLocation } from "react-router-dom";
import { DealerHomeScreen } from "@/components/dealer-app/home/DealerHomeScreen";

export default function DealerHome() {
  const { hash, state } = useLocation();
  const dispatchKey = hash === "#table-arrivals" && typeof state?.dispatchKey === "string"
    ? state.dispatchKey : undefined;
  return <DealerHomeScreen dispatchKey={dispatchKey} />;
}
