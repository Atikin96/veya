import { LogOut } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import "./Header.css";
import { useAuth } from "../../../auth/AuthContext";

const navigation = [
  { name: "Daily dashboard", path: "/" },
  { name: "Nutrition", path: "/nutrition" },
  { name: "Create plan", path: "/plan/create" },
  { name: "Replace item", path: "/plan" },
  { name: "Plan recovery", path: "/recovery" },
  { name: "Workouts", path: "/workouts" },
  { name: "Day review", path: "/history" },
  { name: "Settings", path: "/settings" },
];

function Header() {
  const location = useLocation();
  const { account, logout } = useAuth();

  const currentPage =
    navigation.find((item) => item.path === location.pathname) ??
    navigation.find(
      (item) => item.path !== "/" && location.pathname.startsWith(item.path + "/"),
    );

  return (
    <header className="header">
      <div className="header-breadcrumb">
        <Link to="/">My space /</Link>
        <span className="current-page">{currentPage?.name}</span>
      </div>

      <div className="btns-notification-language">
        {account && <span className="header-account">{account.email}</span>}
        <button type="button" className="signout-button" onClick={logout}>
          <LogOut size={15} />
          <span>Sign out</span>
        </button>
      </div>
    </header>
  );
}

export default Header;
