import { Link, NavLink } from "react-router-dom";
import { useState } from "react";
import "./Sidebar.css";
import { useAuth } from "../../../auth/AuthContext";
import {
  LayoutDashboard,
  CalendarDays,
  Utensils,
  Dumbbell,
  ChartNoAxesCombined,
  Settings,
  Sprout,
  Menu,
  X,
  Leaf,
} from "lucide-react";

const navigation = [
  { name: "Daily dashboard", path: "/", icon: LayoutDashboard },
  { name: "My plan", path: "/plan", icon: CalendarDays },
  { name: "Nutrition", path: "/nutrition", icon: Utensils },
  { name: "Workouts", path: "/workouts", icon: Dumbbell },
  { name: "Day review", path: "/history", icon: ChartNoAxesCombined },
  { name: "Settings", path: "/settings", icon: Settings },
];

function Sidebar() {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const { account } = useAuth();
  const email = account?.email ?? "";
  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <div className="sidebar-logo">
          <Sprout size={26} />
          <span>veya</span>
        </div>
        <button
          className="menu-toggle"
          onClick={() => setIsMenuOpen(!isMenuOpen)}
          aria-label={isMenuOpen ? "Close menu" : "Open menu"}
          aria-expanded={isMenuOpen}
        >
          {isMenuOpen ? <X /> : <Menu />}
        </button>
      </div>
      <nav className={`sidebar-navigation ${isMenuOpen ? "is-open" : ""}`}>
        {navigation.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.path}
              to={item.path}
              onClick={() => setIsMenuOpen(false)}
              end={item.path === "/"}
              className={({ isActive }) =>
                `nav-link ${isActive ? "active" : ""}`
              }
            >
              <Icon />
              <span>{item.name}</span>
            </NavLink>
          );
        })}
      </nav>
      <div className="sidebar-bottom">
        <div className="pace-card">
          <Leaf size={16} className="pace-card-icon" />
          <h4>At your own pace</h4>
          <p>Plans can change. No need to start over.</p>
        </div>
        <Link to="/settings?tab=account" className="sidebar-profile">
          <span className="avatar" aria-hidden="true">
            {email.slice(0, 2).toUpperCase()}
          </span>
          <span className="profile-info">
            <strong>{email}</strong>
            <span>My account</span>
          </span>
        </Link>
      </div>
    </aside>
  );
}

export default Sidebar;
