import { Link, Route, Routes } from 'react-router-dom';
import { CafeCartContext, useCafeCartState } from './viewmodels/useCafeCart';
import CustomerCafeOrderPage from './views/pages/CustomerCafeOrderPage';

export default function CafeCustomerRoutes() {
  const cart = useCafeCartState();
  return (
    <CafeCartContext.Provider value={cart}>
      <Routes>
        <Route index element={<CustomerCafeOrderPage />} />
        <Route path="cart" element={<CustomerCafeOrderPage showCart />} />
        <Route path="checkout" element={<CustomerCafeOrderPage showCart />} />
        <Route path="*" element={<main className="mx-auto max-w-6xl px-4 py-12">
          <h1 className="text-2xl font-bold">Café page unavailable</h1>
          <Link className="text-[#b6ff00]" to="/cafe-order">Back to the café menu</Link>
        </main>} />
      </Routes>
    </CafeCartContext.Provider>
  );
}
