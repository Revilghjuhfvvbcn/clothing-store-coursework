import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  UserRound,
  ArrowDownRight,
  ArrowUpRight,
  ArrowUp,
  ArrowLeft,
  ArrowRight,
  Heart,
  ShoppingBag,
  Search,
  X,
  Plus,
  Minus,
  SlidersHorizontal,
  Check,
  Menu,
  Shirt,
  Trash2,
  ArrowDownUp,
  ChevronDown,
  Ruler,
  ScanLine,
} from 'lucide-react';
import '@fontsource-variable/inter';
import './style.css';

const cash = (n) => new Intl.NumberFormat('ru-RU').format(n) + ' ₽';
const blank = { name: '', category: 'Футболки', size: 'M', price: '', stock: '', color: '#d8ded8' };
const campaigns = [
  ['Новая', 'форма', 'Новая коллекция', 4, 'Модель в мятном худи'],
  ['Лёгкий', 'слой', 'Рубашки', 2, 'Модель в голубой рубашке'],
  ['Свободный', 'крой', 'Футболки', 5, 'Модель в бежевой футболке'],
];

function photoIndex(p) {
  const name = p.name.toLowerCase(),
    group = p.category.toLowerCase();
  if (group.includes('джинс')) return name.includes('классическ') ? 0 : 3;
  if (group.includes('футбол')) return name.includes('оверсайз') ? 1 : 5;
  if (group.includes('толстов') || group.includes('худи')) return 2;
  if (group.includes('рубаш')) return 4;
  return -1;
}

function Photo({ p, flat = false }) {
  let index = photoIndex(p);
  if (index < 0)
    return (
      <span className="unknown" style={{ background: p.color }}>
        <Shirt size={48} />
      </span>
    );
  if (flat) index = [5, 4, 3, 2, 1, 0][index];
  return (
    <span
      role="img"
      aria-label={p.name + (flat ? ' — вид спереди' : ' на модели')}
      className={flat ? 'photo flat' : 'photo'}
      style={{ backgroundPosition: (index % 3) * 50 + '% ' + (index >= 3 ? 100 : 0) + '%' }}
    />
  );
}

function Logo({ onClick }) {
  return (
    <button className="logo" onClick={onClick} aria-label="FORME — главная">
      <i aria-hidden="true" />
      FORME
    </button>
  );
}

function Campaign({ products, catalog, show }) {
  const [slide, setSlide] = useState(0);
  const [first, second, tag, id, alt] = campaigns[slide];
  const item = products.find((p) => p.id === id);
  return (
    <section className={'hero slide' + slide} aria-label="Коллекции">
      <div key={'img' + slide} className="cover" role="img" aria-label={alt} />
      <div className="heroText" key={slide} aria-live="polite">
        <div className="tag">
          <i />
          {tag}
        </div>
        <h1>
          {first}
          <br />
          {second}
          <span>.</span>
        </h1>
        <button className="primary" onClick={() => catalog(slide ? tag : '')}>
          Смотреть {slide ? tag.toLowerCase() : 'каталог'} <ArrowDownRight />
        </button>
      </div>
      <div className="slider">
        <button
          className="round"
          aria-label="Предыдущий образ"
          onClick={() => setSlide((slide + 2) % 3)}
        >
          <ArrowLeft />
        </button>
        <button
          className="round"
          aria-label="Следующий образ"
          onClick={() => setSlide((slide + 1) % 3)}
        >
          <ArrowRight />
        </button>
        <b>0{slide + 1}</b>
        <span>
          <i style={{ transform: 'translateX(' + slide * 100 + '%)' }} />
        </span>
        03
      </div>
      {item && (
        <button
          className="hotspot"
          aria-label={'Открыть товар · ' + item.name}
          onClick={() => show(item)}
        >
          <span className="pulse">
            <Plus />
          </span>
          <span>
            {item.name}
            <strong>{cash(item.price)}</strong>
          </span>
        </button>
      )}
    </section>
  );
}

function Sheet({ title, close, children, drawer = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={drawer ? 'drawer' : ''}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="sheet">
        <div className="sheetHead">
          <h2>{title}</h2>
          <button className="round" aria-label="Закрыть" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

function Details({ p, add, full, heart }) {
  const [flat, swap] = useState(false);
  return (
    <div className="detail">
      <div className="view">
        <Photo p={p} flat={flat} />
      </div>
      <div className="detailInfo">
        <small>{p.category}</small>
        <h2>{cash(p.price)}</h2>
        <p>
          Размер <strong>{p.size}</strong>
        </p>
        <p>{p.stock ? 'На складе · ' + p.stock + ' шт.' : 'Нет в наличии'}</p>
        {photoIndex(p) >= 0 && (
          <button className="soft" onClick={() => swap(!flat)}>
            <ScanLine />
            {flat ? 'На модели' : 'Только вещь'}
          </button>
        )}
        <div className="row">
          <button className="primary" disabled={full} onClick={add}>
            {full ? 'Недоступно' : 'В корзину'}
            <ShoppingBag />
          </button>
          {heart}
        </div>
      </div>
    </div>
  );
}

let token = '';
try {
  token = sessionStorage.getItem('forme:session') || '';
} catch {}
function remember(value) {
  token = value;
  try {
    if (value) sessionStorage.setItem('forme:session', value);
    else sessionStorage.removeItem('forme:session');
  } catch {}
}
async function api(path, method = 'GET', data) {
  const response = await fetch('/api/' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401 && token && path !== 'login') {
      remember('');
      window.dispatchEvent(new Event('forme-expired'));
    }
    throw Error(result.error || 'Ошибка сервера');
  }
  return result;
}
function useSaved(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('forme:' + key)) ?? initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('forme:' + key, JSON.stringify(value));
    } catch {}
  }, [value, key]);
  return [value, setValue];
}
function Bars({ data, amount }) {
  const max = Math.max(1, ...data.map((x) => x[1]));
  return data.length ? (
    <div>
      {data.map(([label, value]) => (
        <div className="bar" key={label}>
          <span>{label}</span>
          <div>
            <i style={{ width: (100 * value) / max + '%' }} />
          </div>
          <b>{amount ? cash(value) : value}</b>
        </div>
      ))}
    </div>
  ) : (
    <p className="muted">Данные появятся после оформления заказов.</p>
  );
}
function AccessForm({ busy, submit, signup, toggle, error }) {
  return (
    <form className="access" onSubmit={submit}>
      <p className="muted">
        {signup
          ? 'Регистрация покупателя'
          : 'Войдите, чтобы оформить заказ или открыть свой профиль.'}
      </p>
      <label>
        Логин
        <input
          name="login"
          autoCapitalize="none"
          autoComplete="username"
          required
          minLength={3}
          maxLength={32}
          placeholder="Латиница, цифры, дефис или _"
        />
      </label>
      <label>
        Пароль
        <input
          name="password"
          type="password"
          required
          minLength={signup ? 12 : 1}
          maxLength={72}
          autoComplete={signup ? 'new-password' : 'current-password'}
          placeholder={signup ? 'Не менее 12 символов' : 'Введите пароль'}
        />
      </label>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button className="primary" disabled={busy}>
        {busy ? 'Подождите…' : signup ? 'Зарегистрироваться' : 'Войти'}
        <ArrowRight />
      </button>
      <button type="button" className="text-button" disabled={busy} onClick={toggle}>
        {signup ? 'Уже есть аккаунт? Войти' : 'Создать аккаунт'}
      </button>
    </form>
  );
}
function App() {
  const [user, setUser] = useState(null);
  const admin = user?.role === 'admin';
  const [afterLogin, returnCart] = useState(false);
  const generation = useRef(0);
  function clearAccount() {
    ++generation.current;
    remember('');
    setUser(null);
    setOrders([]);
    E(null);
    F(blank);
    setPage('shop');
    open(null);
  }
  async function login(e) {
    e.preventDefault();
    if (busy) return;
    const fields = new FormData(e.currentTarget);
    const password = fields.get('password');
    if (new TextEncoder().encode(password).length > 72) {
      warn('Слишком длинный пароль. Максимум 72 байта.');
      return;
    }
    lock(true);
    warn('');
    try {
      const data = await api(panel, 'POST', { login: fields.get('login').trim(), password });
      remember(data.token);
      setUser(data.user);
      open(afterLogin ? 'cart' : null);
      returnCart(false);
      tell('Вы вошли как ' + data.user.login);
      await refresh();
    } catch (err) {
      warn(err.message);
    } finally {
      lock(false);
    }
  }
  async function logout() {
    lock(true);
    warn('');
    try {
      await api('logout', 'POST', {});
      clearAccount();
      tell('Вы вышли из аккаунта');
    } catch {
      warn('Не удалось завершить сеанс. Повторите выход.');
    } finally {
      lock(false);
    }
  }
  function access(cart = false) {
    returnCart(cart);
    warn('');
    open(user ? 'profile' : 'login');
  }
  const [products, setProducts] = useState([]),
    [orders, setOrders] = useState([]);
  const [page, setPage] = useState('shop'),
    [panel, open] = useState(null);
  const [cart, setCart] = useSaved('cart', {}),
    [likes, like] = useSaved('likes', []);
  const [category, choose] = useState(''),
    [search, query] = useState(''),
    [order, sort] = useState('default');
  const [size, selectSize] = useState(''),
    [available, stockOnly] = useState(false);
  const [filters, expand] = useState(false),
    [busy, lock] = useState(false);
  const [message, tell] = useState(''),
    [error, warn] = useState(''),
    [loaded, ready] = useState(false);
  const [form, F] = useState(blank),
    [edit, E] = useState(null),
    [from, A] = useState(''),
    [to, B] = useState('');
  const catalogRef = useRef(null),
    searchRef = useRef(null);
  async function refresh() {
    const current = ++generation.current;
    try {
      const [items, session] = await Promise.all([api('products'), api('session')]);
      if (current !== generation.current) return;
      setProducts(items);
      ready(true);
      if (!session.user && token) {
        clearAccount();
        warn('Сеанс завершён. Войдите снова.');
        return;
      }
      setUser(session.user);
      const sales = session.user?.role === 'admin' ? await api('orders') : [];
      if (current === generation.current) setOrders(sales);
    } catch (err) {
      if (current === generation.current) warn(err.message || 'Не удалось загрузить данные.');
    }
  }
  useEffect(() => {
    function expired() {
      clearAccount();
      warn('Сеанс завершён. Войдите снова.');
    }
    window.addEventListener('forme-expired', expired);
    refresh();
    return () => window.removeEventListener('forme-expired', expired);
  }, []);
  useEffect(() => {
    if (!user) return;
    const check = () => {
      if (document.visibilityState === 'visible' && !busy) refresh();
    };
    const timer = setInterval(check, 60000);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', check);
    };
  }, [user?.login, busy]);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => tell(''), 3600);
    return () => clearTimeout(timer);
  }, [message]);
  useEffect(() => {
    if (panel === 'search') searchRef.current?.focus();
  }, [panel]);
  function go(next) {
    open(null);
    setPage(next);
    warn('');
    tell('');
    window.scrollTo(0, 0);
  }
  function reset() {
    query('');
    choose('');
    selectSize('');
    stockOnly(false);
    sort('default');
    expand(false);
  }
  function catalog(filter = '', term = '') {
    go('shop');
    reset();
    choose(filter);
    query(term);
    requestAnimationFrame(() => catalogRef.current?.scrollIntoView());
  }
  function home() {
    reset();
    go('shop');
  }
  function close() {
    if (!busy) {
      open(null);
      warn('');
    }
  }
  const categories = [...new Set(products.map((p) => p.category))].sort((a, b) =>
    a.localeCompare(b, 'ru'),
  );
  const sizes = [...new Set(products.map((p) => p.size))].sort();
  const saved = page === 'favorites';
  const visible = products.filter(
    (p) =>
      (!saved || likes.includes(p.id)) &&
      (!category || category === p.category) &&
      (!size || size === p.size) &&
      (!available || p.stock > 0) &&
      p.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  if (order !== 'default')
    visible.sort((a, b) => (order === 'low' ? a.price - b.price : b.price - a.price));
  const lines = products.filter((p) => cart[p.id]);
  const count = lines.reduce((n, p) => n + cart[p.id], 0);
  const total = lines.reduce((n, p) => n + p.price * cart[p.id], 0);
  const full = (p) => (cart[p.id] || 0) >= Math.min(p.stock, 1000);
  function change(id, n) {
    setCart((current) => {
      const next = { ...current };
      if (n > 0) next[id] = n;
      else delete next[id];
      return next;
    });
  }
  function add(p) {
    if (full(p)) return;
    change(p.id, (cart[p.id] || 0) + 1);
    warn('');
    open('cart');
  }
  function heart(p) {
    const active = likes.includes(p.id);
    return (
      <button
        className="round love"
        aria-label={(active ? 'Убрать из избранного · ' : 'В избранное · ') + p.name}
        aria-pressed={active}
        onClick={() => like(active ? likes.filter((id) => id !== p.id) : [...likes, p.id])}
      >
        <Heart />
      </button>
    );
  }
  async function checkout() {
    if (busy || !count) return;
    if (!user) {
      access(true);
      return;
    }
    lock(true);
    warn('');
    try {
      const result = await api('orders', 'POST', {
        items: lines.map(({ id }) => ({ id, quantity: cart[id] })),
      });
      setCart({});
      open(null);
      tell('Заказ №' + result.id + ' оформлен');
      await refresh();
    } catch (e) {
      warn(e.message);
      await refresh();
    } finally {
      lock(false);
    }
  }
  async function save(e) {
    e.preventDefault();
    if (busy) return;
    lock(true);
    warn('');
    try {
      await api(edit ? 'products/' + edit : 'products', edit ? 'PUT' : 'POST', {
        ...form,
        price: +form.price,
        stock: +form.stock,
      });
      F(blank);
      E(null);
      tell('Товар сохранён');
      await refresh();
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  const filtered = orders.filter(
    (o) => (!from || o.created.slice(0, 10) >= from) && (!to || o.created.slice(0, 10) <= to),
  );
  const months = {},
    cats = Object.create(null);
  for (const o of filtered) {
    const month = o.created.slice(0, 7);
    months[month] = (months[month] || 0) + o.total;
    for (const i of o.items) {
      cats[i.category] ??= { n: 0, sum: 0 };
      cats[i.category].n += i.quantity;
      cats[i.category].sum += i.price * i.quantity;
    }
  }
  const navigation = (
    <>
      <button onClick={() => catalog()}>Каталог</button>
      <button onClick={() => open('about')}>О бренде</button>
      {admin && (
        <>
          <button onClick={() => go('admin')}>Управление</button>
          <button onClick={() => go('reports')}>Отчёты</button>
        </>
      )}
    </>
  );
  const problem = error && (
    <div role="alert" className="error">
      {error}{' '}
      <button
        onClick={() => {
          warn('');
          refresh();
        }}
      >
        Обновить
      </button>
    </div>
  );
  return (
    <>
      <header className="wrap">
        <Logo onClick={home} />
        <nav>{navigation}</nav>
        <div className="tools">
          <button
            className="account"
            aria-label={user ? 'Профиль ' + user.login : 'Войти'}
            title={user ? user.login : 'Войти'}
            onClick={() => access()}
          >
            <UserRound />
            <span>{user ? user.login : 'Войти'}</span>
          </button>
          <button aria-label="Поиск" onClick={() => open('search')}>
            <Search />
          </button>
          <button
            aria-label="Избранное"
            aria-pressed={saved}
            onClick={() => {
              reset();
              go(saved ? 'shop' : 'favorites');
            }}
          >
            <Heart />
            {likes.length > 0 && <b>{likes.length}</b>}
          </button>
          <button aria-label={'Корзина (' + count + ')'} onClick={() => open('cart')}>
            <ShoppingBag />
            <b>{count}</b>
          </button>
          <button className="hamburger" aria-label="Меню" onClick={() => open('menu')}>
            <Menu />
          </button>
        </div>
      </header>
      {message && (
        <div className="toast" role="status">
          <Check />
          {message}
        </div>
      )}
      <main className="wrap">
        {!panel && problem}
        {page === 'shop' && <Campaign products={products} catalog={catalog} show={open} />}
        {(page === 'shop' || saved) && (
          <section className="catalog" id="catalog" ref={catalogRef}>
            <div className="catalogTop">
              <h2>
                {saved ? 'Избранное' : 'Каталог'}
                <sup>{visible.length}</sup>
              </h2>
              <div className="chips">
                {['', ...categories].map((c) => (
                  <button key={c} aria-pressed={category === c} onClick={() => choose(c)}>
                    {c || 'Все'}
                  </button>
                ))}
              </div>
              <div className="sort">
                <button className="soft" aria-expanded={filters} onClick={() => expand(!filters)}>
                  <SlidersHorizontal />
                  Фильтры{(size || available) && ' •'}
                </button>
                <label className="sortSelect">
                  <ArrowDownUp />
                  <span>
                    {order === 'low' ? 'Дешевле' : order === 'high' ? 'Дороже' : 'Сортировка'}
                  </span>
                  <ChevronDown />
                  <select
                    aria-label="Сортировка"
                    value={order}
                    onChange={(e) => sort(e.target.value)}
                  >
                    <option value="default">По умолчанию</option>
                    <option value="low">Сначала дешевле</option>
                    <option value="high">Сначала дороже</option>
                  </select>
                </label>
              </div>
            </div>
            {filters && (
              <div className="filterRow">
                <label>
                  Размер{' '}
                  <select value={size} onChange={(e) => selectSize(e.target.value)}>
                    <option value="">Все</option>
                    {sizes.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={available}
                    onChange={(e) => stockOnly(e.target.checked)}
                  />{' '}
                  В наличии
                </label>
                <button className="text-button" onClick={reset}>
                  Сбросить
                </button>
              </div>
            )}
            {search && (
              <button className="soft term" onClick={() => query('')}>
                Поиск «{search}» <X />
              </button>
            )}
            <div className="grid">
              {visible.map((p) => (
                <article key={p.id} className="card">
                  <button
                    className="view"
                    onClick={() => open(p)}
                    aria-label={'Посмотреть ' + p.name}
                  >
                    <Photo p={p} />
                  </button>
                  {heart(p)}
                  <div className="info">
                    <button onClick={() => open(p)}>{p.name}</button>
                    <strong>{cash(p.price)}</strong>
                  </div>
                  <div className="buy">
                    <small>
                      {p.category} · {p.size}
                    </small>
                    <button disabled={full(p)} onClick={() => add(p)}>
                      {!p.stock ? (
                        'Нет в наличии'
                      ) : full(p) ? (
                        'Уже в корзине'
                      ) : (
                        <>
                          В корзину <Plus />
                        </>
                      )}
                    </button>
                  </div>
                </article>
              ))}
            </div>
            {!loaded && !error && <p>Загружаем каталог…</p>}
            {loaded && !visible.length && (
              <div className="empty">
                <h3>{saved && !likes.length ? 'В избранном пока пусто' : 'Товары не найдены'}</h3>
                <button className="primary" onClick={() => catalog()}>
                  Все товары <ArrowRight />
                </button>
              </div>
            )}
          </section>
        )}
        {admin && page === 'admin' && (
          <section className="section">
            <p className="eyebrow">КАТАЛОГ И ОСТАТКИ</p>
            <h1 className="page-title">Управление товарами</h1>
            <p className="muted">Редактирование доступно администратору.</p>
            <div className="admin-layout">
              <form className="panel" onSubmit={save}>
                <h2>{edit ? 'Изменить товар' : 'Новый товар'}</h2>
                {[
                  ['name', 'Название', 'text'],
                  ['category', 'Категория', 'text'],
                  ['size', 'Размер', 'text'],
                  ['price', 'Цена, ₽', 'number'],
                  ['stock', 'Остаток', 'number'],
                  ['color', 'Цвет карточки', 'color'],
                ].map(([k, label, type]) => (
                  <label key={k}>
                    {label}
                    <input
                      required
                      type={type}
                      min={k === 'price' ? 1 : k === 'stock' ? 0 : undefined}
                      max={k === 'price' ? 10000000 : k === 'stock' ? 100000 : undefined}
                      value={form[k]}
                      onChange={(e) => F({ ...form, [k]: e.target.value })}
                    />
                  </label>
                ))}
                <button className="primary" disabled={busy}>
                  Сохранить
                </button>
                {edit && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      E(null);
                      F(blank);
                    }}
                  >
                    Отменить
                  </button>
                )}
              </form>
              <div className="panel">
                <h2>Товары</h2>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Название</th>
                        <th>Размер</th>
                        <th>Цена</th>
                        <th>Остаток</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {products.map((p) => (
                        <tr key={p.id}>
                          <td>
                            {p.name}
                            <small>{p.category}</small>
                          </td>
                          <td>{p.size}</td>
                          <td>{cash(p.price)}</td>
                          <td>{p.stock}</td>
                          <td>
                            <button
                              className="text-button"
                              onClick={() => {
                                E(p.id);
                                F(p);
                                window.scrollTo(0, 0);
                              }}
                            >
                              Изменить
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </section>
        )}
        {admin && page === 'reports' && (
          <section className="section">
            <p className="eyebrow">АНАЛИТИКА МАГАЗИНА</p>
            <h1 className="page-title">Отчёты и графики</h1>
            <div className="date-filter">
              <label>
                С <input type="date" value={from} onChange={(e) => A(e.target.value)} />
              </label>
              <label>
                По <input type="date" value={to} onChange={(e) => B(e.target.value)} />
              </label>
              <button
                className="text-button"
                onClick={() => {
                  A('');
                  B('');
                }}
              >
                За всё время
              </button>
            </div>
            <div className="summary">
              <div>
                <span>Заказов за период</span>
                <strong>{filtered.length}</strong>
              </div>
              <div>
                <span>Выручка за период</span>
                <strong>{cash(filtered.reduce((a, o) => a + o.total, 0))}</strong>
              </div>
              <div>
                <span>Товаров на складе</span>
                <strong>{products.reduce((a, p) => a + p.stock, 0)}</strong>
              </div>
            </div>
            <div className="chart-grid">
              <div className="panel">
                <h2>Продажи по месяцам</h2>
                <Bars data={Object.entries(months).sort()} amount />
              </div>
              <div className="panel">
                <h2>Продажи по категориям</h2>
                <Bars data={Object.entries(cats).map(([k, v]) => [k, v.n])} />
              </div>
            </div>
            <div className="panel report">
              <h2>1. Заказы за период</h2>
              {filtered.length ? (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Заказ</th>
                        <th>Дата</th>
                        <th>Состав</th>
                        <th>Сумма</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((o) => (
                        <tr key={o.id}>
                          <td>№{o.id}</td>
                          <td>{o.created.slice(0, 10)}</td>
                          <td>
                            {o.items.map((i) => `${i.name} (${i.size}) × ${i.quantity}`).join(', ')}
                          </td>
                          <td>{cash(o.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="muted">За выбранный период заказов нет.</p>
              )}
            </div>
            <div className="panel report">
              <h2>2. Продажи по категориям</h2>
              <table>
                <thead>
                  <tr>
                    <th>Категория</th>
                    <th>Продано</th>
                    <th>Сумма</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(cats).map(([k, v]) => (
                    <tr key={k}>
                      <td>{k}</td>
                      <td>{v.n}</td>
                      <td>{cash(v.sum)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!Object.keys(cats).length && <p className="muted">Пока нет продаж.</p>}
            </div>
            <div className="panel report">
              <h2>3. Остатки на складе</h2>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Товар</th>
                      <th>Категория</th>
                      <th>Размер</th>
                      <th>Остаток</th>
                    </tr>
                  </thead>
                  <tbody>
                    {products.map((p) => (
                      <tr key={p.id}>
                        <td>{p.name}</td>
                        <td>{p.category}</td>
                        <td>{p.size}</td>
                        <td>{p.stock}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}
      </main>

      <footer>
        <div className="wrap">
          <div className="footTop">
            <div>
              <Logo onClick={home} />
              <p>Базовая одежда для города.</p>
            </div>
            <div>
              <h3>Коллекция</h3>
              {categories.map((c) => (
                <button key={c} onClick={() => catalog(c)}>
                  {c}
                </button>
              ))}
            </div>
            <div>
              <h3>Покупателю</h3>
              <button onClick={() => open('sizes')}>Размеры</button>
              <button onClick={() => open('help')}>Как оформить заказ</button>
              <button
                onClick={() => {
                  reset();
                  go('favorites');
                }}
              >
                Избранное
              </button>
              <button onClick={() => open('cart')}>Корзина</button>
            </div>
            <div>
              <h3>Магазин</h3>
              {navigation}
            </div>
            <button
              className="round up"
              aria-label="Наверх"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            >
              <ArrowUp />
            </button>
          </div>
          <div className="footBase">
            <span>© FORME 2026</span>
            <span>Учебный магазин · Без оплаты и доставки</span>
          </div>
        </div>
      </footer>
      {panel === 'cart' && (
        <Sheet drawer title={'Корзина · ' + count} close={close}>
          {problem}
          {!count ? (
            <div className="empty">
              <ShoppingBag />
              <h3>Здесь пока пусто</h3>
              <button className="primary" onClick={() => catalog()}>
                В каталог
                <ArrowRight />
              </button>
            </div>
          ) : (
            <>
              <div className="cartList">
                {lines.map((p) => (
                  <div className="cartLine" key={p.id}>
                    <div className="view">
                      <Photo p={p} />
                    </div>
                    <div>
                      <strong>{p.name}</strong>
                      <p>Размер {p.size}</p>
                      <div className="row quantity">
                        <button
                          disabled={busy}
                          aria-label="Уменьшить"
                          onClick={() => change(p.id, cart[p.id] - 1)}
                        >
                          <Minus />
                        </button>
                        {cart[p.id]}
                        <button
                          aria-label="Увеличить"
                          disabled={busy || full(p)}
                          onClick={() => change(p.id, cart[p.id] + 1)}
                        >
                          <Plus />
                        </button>
                      </div>
                    </div>
                    <div>
                      <strong>{cash(p.price * cart[p.id])}</strong>
                      <button disabled={busy} aria-label="Удалить" onClick={() => change(p.id, 0)}>
                        <Trash2 />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="checkout">
                <div>
                  Итого <b>{cash(total)}</b>
                </div>
                <p>Учебный заказ без оплаты и доставки</p>
                <button className="primary" disabled={busy} onClick={checkout}>
                  {busy ? 'Оформляем…' : user ? 'Оформить заказ' : 'Войти и оформить'}{' '}
                  <ArrowUpRight />
                </button>
                <button className="text-button" onClick={close}>
                  Продолжить выбор
                </button>
              </div>
            </>
          )}
        </Sheet>
      )}
      {(panel === 'login' || panel === 'register') && (
        <Sheet title={panel === 'login' ? 'Вход в FORME' : 'Создать аккаунт'} close={close}>
          <AccessForm
            key={panel}
            submit={login}
            busy={busy}
            signup={panel === 'register'}
            error={error}
            toggle={() => {
              warn('');
              open(panel === 'register' ? 'login' : 'register');
            }}
          />
        </Sheet>
      )}
      {panel === 'profile' && user && (
        <Sheet title="Профиль" close={close}>
          <div className="access">
            <h3>{user.login}</h3>
            <p className="muted">{admin ? 'Администратор' : 'Покупатель'}</p>
            {admin && (
              <>
                <button className="soft" onClick={() => go('admin')}>
                  Управление товарами
                </button>
                <button className="soft" onClick={() => go('reports')}>
                  Отчёты и графики
                </button>
              </>
            )}
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <button className="primary" disabled={busy} onClick={logout}>
              Выйти
            </button>
          </div>
        </Sheet>
      )}
      {panel === 'search' && (
        <Sheet title="Поиск товаров" close={close}>
          <form
            className="row search"
            onSubmit={(e) => {
              e.preventDefault();
              catalog('', search.trim());
            }}
          >
            <input
              placeholder="Например, худи"
              ref={searchRef}
              value={search}
              onChange={(e) => query(e.target.value)}
            />
            <button className="round" aria-label="Найти">
              <ArrowRight />
            </button>
          </form>
          <div className="hits">
            {products
              .filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()))
              .map((p) => (
                <button key={p.id} onClick={() => open(p)}>
                  {p.name}
                  <span>{cash(p.price)}</span>
                </button>
              ))}
            {!products.some((p) => p.name.toLowerCase().includes(search.trim().toLowerCase())) && (
              <p>Товары не найдены.</p>
            )}
          </div>
        </Sheet>
      )}
      {typeof panel === 'object' && panel && (
        <Sheet title={panel.name} close={close}>
          <Details p={panel} full={full(panel)} add={() => add(panel)} heart={heart(panel)} />
        </Sheet>
      )}
      {panel === 'menu' && (
        <Sheet title="Меню" close={close}>
          <div className="hits">
            {navigation}
            <button onClick={() => access()}>{user ? 'Профиль' : 'Войти'}</button>
          </div>
        </Sheet>
      )}
      {panel === 'about' && (
        <Sheet title="О FORME" close={close}>
          <p>
            FORME — учебный магазин повседневной одежды. В коллекции сочетаются свободный крой,
            спокойные цвета и простые силуэты.
          </p>
          <button className="primary" onClick={() => catalog()}>
            К коллекции
            <ArrowDownRight />
          </button>
        </Sheet>
      )}
      {panel === 'help' && (
        <Sheet title="Как оформить заказ" close={close}>
          <p>
            Выбери вещь своего размера и нажми «В корзину». Проверь количество и итоговую сумму,
            затем войди в аккаунт или зарегистрируйся и нажми «Оформить заказ».
          </p>
          <p>На экране появится номер заказа. Заказ учебный, без оплаты и доставки.</p>
          <button className="primary" onClick={() => open('cart')}>
            Открыть корзину <ShoppingBag />
          </button>
        </Sheet>
      )}
      {panel === 'sizes' && (
        <Sheet title="Доступные размеры" close={close}>
          <p>Выбери размер, чтобы увидеть вещи в наличии.</p>
          <div className="hits">
            {sizes.map((s) => (
              <button
                key={s}
                onClick={() => {
                  catalog();
                  selectSize(s);
                  stockOnly(true);
                  expand(true);
                }}
              >
                <Ruler /> {s}
                <span>{products.filter((p) => p.size === s && p.stock).length} шт. в каталоге</span>
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}
createRoot(document.getElementById('root')).render(<App />);
