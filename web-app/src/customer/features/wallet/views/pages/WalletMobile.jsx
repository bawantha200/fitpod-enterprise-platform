import { useRef, useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Plus, Wallet, X } from 'lucide-react';

function MoneySheet({ children, close }) {
  const dialog = useRef(null);
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  return <dialog ref={dialog} className="money-sheet" aria-label="Add Money" onClose={close}
    onClick={event => { if (event.target === dialog.current) close(); }}>
    <div>
      <button className="float-right" aria-label="Close" onClick={close}><X /></button>
      {children}
    </div>
  </dialog>;
}

export default function WalletMobile({ name, balance, formatPrice, isLoading, messages, error, transactions,
  formatDate, topup, history, isReviewing, loadWallet }) {
  const [adding, setAdding] = useState(false);
  const [all, setAll] = useState(false);
  const loadFailed = error && balance === null;
  return <div className="phone-wallet">
    <h1>Your wallet.</h1>
    <p>{name}, everything in one place.</p>
    <section className="phone-balance">
      <h2>AVAILABLE BALANCE <Wallet size={22} strokeWidth={1.8} /></h2>
      <strong className={!isLoading && balance == null ? 'unavailable' : undefined}>{isLoading ? 'Loading…' : balance == null ? 'Balance unavailable' : formatPrice(balance)}</strong>
      <small>LKR</small>
    </section>
    {!loadFailed && messages}
    {topup && <button className="phone-add" onClick={() => setAdding(true)}>Add Money <Plus size={18} /></button>}
    {topup && adding && !isReviewing && <MoneySheet close={() => setAdding(false)}>
      {error && balance !== null && <p role="alert" className="text-red-200 text-sm">{error}</p>}
      {topup}
    </MoneySheet>}
    <h2>{all ? 'Transaction history' : 'Recent transactions'}
      <button onClick={() => setAll(!all)}>{all ? 'Recent' : 'All history'}</button>
    </h2>
    {loadFailed ? <>{messages}<p>Transaction history unavailable.</p></> : all ? history : <section className="phone-recent">
      {isLoading ? <p>Loading transactions…</p> : !transactions.length &&
        <p>No wallet transactions yet.</p>}
      {transactions.slice(0, 5).map(item => {
        const credit = item.type === 'credit';
        const Icon = credit ? ArrowDownLeft : ArrowUpRight;
        return <article key={item.id}>
          <Icon className={credit ? 'credit' : ''} />
          <div><strong>{item.title}</strong><p>{formatDate(item.createdAt)}</p></div>
          <strong className={credit ? 'credit' : ''}>{credit ? '+' : '−'} {formatPrice(item.amount)}</strong>
          <p>{item.referenceId || item.id} · {item.status}</p>
          {item.balanceAfter != null && <p>Balance after transaction <b>{formatPrice(item.balanceAfter)}</b></p>}
        </article>;
      })}
    </section>}
    {!isLoading && <footer>Wallet balance is updated after PayHere confirms a payment.<br />
      <button disabled={isLoading} onClick={loadWallet}>Refresh wallet</button>
    </footer>}
  </div>;
}
