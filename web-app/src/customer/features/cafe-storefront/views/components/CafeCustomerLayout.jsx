/**
 * CafeCustomerLayout.jsx  (View component)
 * The frame around every customer cafe page: the FitPod header with
 * "Cafe", "My orders" and the cart button, and the page below it.
 *
 * NOTE: this is the cafe's own simple header, in the same black and
 * lime style as the website. When the team agrees, it can be replaced
 * by the website's shared Header and Footer by changing this one file.
 */
import { Link, NavLink, Outlet } from 'react-router-dom';
import { ShoppingBag } from 'lucide-react';
import useCafeCart from '../../viewmodels/useCafeCart';
import { CAFE_ORDER_PATHS } from '../../constants/cafeCustomerConfig';

export default function CafeCustomerLayout() {
  const cart = useCafeCart();
  const navClass = ({ isActive }) =>
    `rounded-lg px-3 py-2 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-[#b6ff00] ${
      isActive ? 'text-[#b6ff00]' : 'text-white hover:text-[#b6ff00]'
    }`;

  return (
    <div className="min-h-screen bg-black font-sans text-white">
      <header className="sticky top-0 z-30 border-b border-[#303030] bg-black/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Link to="/" aria-label="FitPod home" className="flex items-center">
            <span className="text-2xl font-extrabold tracking-tight">FitPod</span>
            <span aria-hidden="true" className="ml-1 mt-2 h-2 w-2 rounded-full bg-[#b6ff00]" />
          </Link>

          <nav aria-label="Cafe" className="flex items-center gap-1">
            <NavLink to={CAFE_ORDER_PATHS.menu} end className={navClass}>
              Cafe
            </NavLink>
            <NavLink to={CAFE_ORDER_PATHS.orders} className={navClass}>
              My orders
            </NavLink>
            <Link
              to={CAFE_ORDER_PATHS.cart}
              aria-label={`Cart, ${cart.itemCount} ${cart.itemCount === 1 ? 'item' : 'items'}`}
              className="relative ml-2 rounded-lg border border-[#303030] p-2 transition hover:border-[#b6ff00] focus-visible:outline-2 focus-visible:outline-[#b6ff00]"
            >
              <ShoppingBag size={20} aria-hidden="true" />
              {cart.itemCount > 0 && (
                <span aria-hidden="true" className="absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#b6ff00] px-1 text-[10px] font-extrabold text-black">
                  {cart.itemCount}
                </span>
              )}
            </Link>
            {import.meta.env.DEV && (
              <Link to="/cafe-portal" className="ml-3 hidden text-[10px] text-[#777777] hover:text-white sm:inline">
                Dev: staff view
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-8">
        <Outlet />
      </main>
    </div>
  );
}
