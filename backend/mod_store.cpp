#include <httpd.h>
#include <http_config.h>
#include <http_protocol.h>
#include <http_request.h>
#include <apr_strings.h>
#include <apr_general.h>
#include <apr_md5.h>
#include <openssl/sha.h>
#include <fstream>
#include <sqlite3.h>
#include <nlohmann/json.hpp>
#include <string>
#include <stdexcept>
#include <memory>
#include <cstdlib>

using json = nlohmann::json;
extern "C" {
extern module AP_MODULE_DECLARE_DATA store_module;
}
namespace {
struct DB {
    sqlite3 *db = nullptr;
    explicit DB(const char *path) {
        if (sqlite3_open_v2(path, &db,
                            SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX,
                            nullptr) != SQLITE_OK) {
            std::string e = db ? sqlite3_errmsg(db) : "open failed";
            if (db)
                sqlite3_close(db);
            throw std::runtime_error(e);
        }
        sqlite3_busy_timeout(db, 5000);
        exec("PRAGMA foreign_keys=ON");
    }
    ~DB() { sqlite3_close(db); }
    void exec(const char *sql) {
        char *e = nullptr;
        if (sqlite3_exec(db, sql, nullptr, nullptr, &e) != SQLITE_OK) {
            std::string s = e ? e : "database error";
            sqlite3_free(e);
            throw std::runtime_error(s);
        }
    }
};
struct Stmt {
    sqlite3_stmt *s = nullptr;
    Stmt(DB &db, const char *q) {
        if (sqlite3_prepare_v2(db.db, q, -1, &s, nullptr) != SQLITE_OK)
            throw std::runtime_error(sqlite3_errmsg(db.db));
    }
    ~Stmt() { sqlite3_finalize(s); }
    void text(int n, const std::string &x) {
        sqlite3_bind_text(s, n, x.c_str(), -1, SQLITE_TRANSIENT);
    }
    void num(int n, int x) { sqlite3_bind_int(s, n, x); }
    void run() {
        if (sqlite3_step(s) != SQLITE_DONE)
            throw std::runtime_error("database write failed");
    }
};
std::string str(sqlite3_stmt *s, int n) {
    auto p = sqlite3_column_text(s, n);
    return p ? reinterpret_cast<const char *>(p) : "";
}
json product(sqlite3_stmt *s) {
    return {{"id", sqlite3_column_int(s, 0)},
            {"name", str(s, 1)},
            {"category", str(s, 2)},
            {"size", str(s, 3)},
            {"price", sqlite3_column_int(s, 4)},
            {"stock", sqlite3_column_int(s, 5)},
            {"color", str(s, 6)}};
}
void schema(DB &d) {
    d.exec("CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, name TEXT NOT NULL, "
           "category TEXT NOT NULL, size TEXT NOT NULL, price INTEGER NOT NULL CHECK(price>0), "
           "stock INTEGER NOT NULL CHECK(stock>=0), color TEXT NOT NULL)");
    d.exec("CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, created TEXT NOT NULL "
           "DEFAULT CURRENT_TIMESTAMP, total INTEGER NOT NULL)");
    d.exec("CREATE TABLE IF NOT EXISTS order_items(id INTEGER PRIMARY KEY, order_id INTEGER NOT "
           "NULL REFERENCES orders(id), product_name TEXT NOT NULL, category TEXT NOT NULL, size "
           "TEXT NOT NULL, price INTEGER NOT NULL, quantity INTEGER NOT NULL)");
    d.exec("CREATE TABLE IF NOT EXISTS customers(login TEXT PRIMARY KEY "
           "CHECK(login!='admin'),password_hash TEXT NOT NULL)");
    d.exec("CREATE TABLE IF NOT EXISTS sessions(key_hash TEXT PRIMARY KEY, login TEXT NOT "
           "NULL,admin_version TEXT NOT NULL,expires INTEGER NOT NULL)");
    d.exec("CREATE TABLE IF NOT EXISTS order_owners(order_id INTEGER PRIMARY KEY REFERENCES "
           "orders(id),login TEXT NOT NULL)");
    d.exec("CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY)");
    d.exec("BEGIN IMMEDIATE");
    try {
        Stmt seeded(d, "SELECT 1 FROM settings WHERE key='seeded'");
        if (sqlite3_step(seeded.s) != SQLITE_ROW) {
            d.exec("INSERT INTO products(name,category,size,price,stock,color) VALUES ('Футболка "
                   "хлопковая','Футболки','M',1490,12,'#d9ded8'),('Рубашка свободного "
                   "кроя','Рубашки','L',2990,7,'#d1d7e1'),('Джинсы "
                   "прямые','Джинсы','M',3990,9,'#8698aa'),('Худи "
                   "базовое','Толстовки','L',3490,6,'#d8d3c9'),('Футболка "
                   "оверсайз','Футболки','S',1790,8,'#e1d4ca'),('Джинсы "
                   "классические','Джинсы','L',4290,4,'#8090a0')");
            d.exec("INSERT INTO settings VALUES('seeded')");
        }
        d.exec("COMMIT");
    } catch (...) {
        d.exec("ROLLBACK");
        throw;
    }
}
json body(request_rec *r) {
    if (ap_setup_client_block(r, REQUEST_CHUNKED_ERROR) != OK)
        throw std::runtime_error("invalid body");
    std::string data;
    char buf[4096];
    long n;
    while ((n = ap_get_client_block(r, buf, sizeof(buf))) > 0) {
        data.append(buf, n);
        if (data.size() > 65536)
            throw std::runtime_error("body too large");
    }
    if (n < 0)
        throw std::runtime_error("read error");
    return json::parse(data);
}
std::string field(const json &j, const char *key, size_t max) {
    if (!j.contains(key) || !j[key].is_string())
        throw std::runtime_error("Некорректное поле");
    auto v = j[key].get<std::string>();
    if (v.empty() || v.size() > max)
        throw std::runtime_error("Некорректное поле");
    return v;
}
int integer(const json &j, const char *k, int low, int high) {
    if (!j.contains(k) || !j[k].is_number_integer())
        throw std::runtime_error("Некорректное число");
    auto n = j[k].get<long long>();
    if (n < low || n > high)
        throw std::runtime_error("Число вне допустимого диапазона");
    return (int)n;
}
void save_product(DB &d, const json &j, int id) {
    auto name = field(j, "name", 150), category = field(j, "category", 80),
         size = field(j, "size", 20), color = field(j, "color", 20);
    int price = integer(j, "price", 1, 10000000), stock = integer(j, "stock", 0, 100000);
    if (color.size() != 7 || color[0] != '#' ||
        color.find_first_not_of("0123456789abcdefABCDEF", 1) != std::string::npos)
        throw std::runtime_error("Некорректный цвет");
    Stmt s(d,
           id ? "UPDATE products SET name=?,category=?,size=?,price=?,stock=?,color=? WHERE id=?"
              : "INSERT INTO products(name,category,size,price,stock,color) VALUES(?,?,?,?,?,?)");
    s.text(1, name);
    s.text(2, category);
    s.text(3, size);
    s.num(4, price);
    s.num(5, stock);
    s.text(6, color);
    if (id)
        s.num(7, id);
    s.run();
    if (id && sqlite3_changes(d.db) == 0)
        throw std::runtime_error("Товар не найден");
}
// Администратор настраивается владельцем через htpasswd вне корня сайта.
// Регистрация по HTTP всегда создаёт только покупателя.
struct AccessError {
    int code;
    const char *message;
};
constexpr int sessionSeconds = 8 * 60 * 60;
constexpr char adminLogin[] = "admin";

std::string hexString(const unsigned char *data, size_t count) {
    constexpr char alphabet[] = "0123456789abcdef";
    std::string result;
    result.reserve(count * 2);
    for (size_t i = 0; i < count; ++i) {
        result.push_back(alphabet[data[i] >> 4]);
        result.push_back(alphabet[data[i] & 15]);
    }
    return result;
}
std::string digest(const std::string &value) {
    unsigned char hash[SHA256_DIGEST_LENGTH];
    if (!SHA256(reinterpret_cast<const unsigned char *>(value.data()), value.size(), hash))
        throw AccessError{500, "Ошибка сервера"};
    return hexString(hash, sizeof(hash));
}
std::string newToken() {
    unsigned char bytes[32];
    if (apr_generate_random_bytes(bytes, sizeof(bytes)) != APR_SUCCESS)
        throw AccessError{500, "Не удалось создать сессию"};
    return hexString(bytes, sizeof(bytes));
}
std::string hashPassword(const std::string &password) {
    unsigned char salt[16];
    char result[64] = {};
    if (apr_generate_random_bytes(salt, sizeof(salt)) != APR_SUCCESS ||
        apr_bcrypt_encode(password.c_str(), 12, salt, sizeof(salt), result, sizeof(result)) !=
            APR_SUCCESS)
        throw AccessError{500, "Не удалось обработать пароль"};
    return result;
}
std::string adminHash(const std::string &dbPath) {
    std::ifstream input(dbPath + ".admin");
    std::string line;
    if (!std::getline(input, line))
        return {};
    if (!line.empty() && line.back() == '\r')
        line.pop_back();
    if (line.size() != 66 || line.compare(0, 8, "admin:$2") != 0 ||
        (line[8] != 'y' && line[8] != 'b' && line[8] != 'a') || line[9] != '$')
        return {};
    return line.substr(6);
}
std::string tokenHash(request_rec *r) {
    const char *header = apr_table_get(r->headers_in, "Authorization");
    if (!header)
        return {};
    std::string value = header;
    if (value.size() != 71 || value.compare(0, 7, "Bearer ") != 0 ||
        value.find_first_not_of("0123456789abcdef", 7) != std::string::npos)
        return {};
    return digest(value.substr(7));
}
struct Account {
    std::string login;
    bool admin() const { return login == adminLogin; }
    json info() const {
        if (login.empty())
            return nullptr;
        return {{"login", login}, {"role", admin() ? "admin" : "customer"}};
    }
    void requireLogin() const {
        if (login.empty())
            throw AccessError{401, "Войдите в аккаунт"};
    }
    void requireAdmin() const {
        requireLogin();
        if (!admin())
            throw AccessError{403, "Доступно только администратору"};
    }
};
Account currentAccount(DB &d, request_rec *r, const std::string &dbPath) {
    auto key = tokenHash(r);
    if (key.empty())
        return {};
    Stmt s(d, "SELECT login,admin_version FROM sessions WHERE key_hash=? AND expires>unixepoch()");
    s.text(1, key);
    if (sqlite3_step(s.s) != SQLITE_ROW)
        return {};
    Account user{str(s.s, 0)};
    if (user.admin()) {
        auto hash = adminHash(dbPath);
        if (hash.empty() || digest(hash) != str(s.s, 1))
            return {};
    }
    return user;
}
json authenticate(DB &d, request_rec *r, const std::string &dbPath, bool signup) {
    auto data = body(r);
    auto login = field(data, "login", 32);
    auto password = field(data, "password", 1024);
    if (login.size() < 3 ||
        login.find_first_not_of(
            "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-") !=
            std::string::npos)
        throw AccessError{
            400,
            "Логин от 3 до 32 символов. Используйте латиницу, цифры, дефис или подчёркивание."};
    for (char &c : login)
        if (c >= 'A' && c <= 'Z')
            c += 'a' - 'A';
    if (password.size() > 72 || password.find('\0') != std::string::npos || (signup && password.size() < 12))
        throw AccessError{400, "Пароль должен содержать от 12 до 72 байт"};
    Account user{login};
    std::string version;
    if (signup) {
        if (user.admin() || data.contains("role"))
            throw AccessError{403, "Можно создать только аккаунт покупателя"};
        Stmt add(d, "INSERT OR IGNORE INTO customers(login,password_hash) VALUES(?,?)");
        add.text(1, login);
        add.text(2, hashPassword(password));
        add.run();
        if (!sqlite3_changes(d.db))
            throw AccessError{409, "Логин занят"};
    } else {
        std::string hash;
        if (user.admin()) {
            hash = adminHash(dbPath);
            version = digest(hash);
        } else {
            Stmt s(d, "SELECT password_hash FROM customers WHERE login=?");
            s.text(1, login);
            if (sqlite3_step(s.s) == SQLITE_ROW)
                hash = str(s.s, 0);
        }
        if (hash.empty() || apr_password_validate(password.c_str(), hash.c_str()) != APR_SUCCESS)
            throw AccessError{401, "Неверный логин или пароль"};
    }
    std::string token = newToken();
    Stmt clean(d, "DELETE FROM sessions WHERE expires<=unixepoch() OR key_hash=?");
    clean.text(1, tokenHash(r));
    clean.run();
    Stmt insert(
        d,
        "INSERT INTO sessions(key_hash,login,admin_version,expires) VALUES(?,?,?,unixepoch()+?)");
    insert.text(1, digest(token));
    insert.text(2, login);
    insert.text(3, version);
    insert.num(4, sessionSeconds);
    insert.run();
    return {{"token", token}, {"user", user.info()}};
}

json handle(DB &d, request_rec *r, const std::string &dbPath) {
    std::string path = r->uri, method = r->method;
    if (path == "/api/products" && method == "GET") {
        json out = json::array();
        Stmt s(d, "SELECT id,name,category,size,price,stock,color FROM products ORDER BY id DESC");
        while (sqlite3_step(s.s) == SQLITE_ROW)
            out.push_back(product(s.s));
        return out;
    }
    if (path == "/api/register" && method == "POST")
        return authenticate(d, r, dbPath, true);
    if (path == "/api/login" && method == "POST")
        return authenticate(d, r, dbPath, false);
    if (path == "/api/logout" && method == "POST") {
        Stmt drop(d, "DELETE FROM sessions WHERE key_hash=?");
        drop.text(1, tokenHash(r));
        drop.run();
        return {{"ok", true}};
    }
    const auto user = currentAccount(d, r, dbPath);
    if (path == "/api/session" && method == "GET")
        return {{"user", user.info()}};
    // Все остальные операции закрыты по умолчанию.
    if (path == "/api/orders" && method == "POST")
        user.requireLogin();
    else
        user.requireAdmin();
    if (path == "/api/products" && method == "POST") {
        save_product(d, body(r), 0);
        return {{"ok", true}};
    }
    if (path.rfind("/api/products/", 0) == 0 && method == "PUT") {
        auto idstr = path.substr(14);
        if (idstr.empty() || idstr.find_first_not_of("0123456789") != std::string::npos)
            throw std::runtime_error("Некорректный номер");
        int id = std::stoi(idstr);
        if (id < 1)
            throw std::runtime_error("Некорректный номер");
        save_product(d, body(r), id);
        return {{"ok", true}};
    }
    if (path == "/api/orders" && method == "GET") {
        json out = json::array();
        Stmt s(d, "SELECT id,created,total FROM orders ORDER BY id DESC LIMIT 1000");
        while (sqlite3_step(s.s) == SQLITE_ROW) {
            int id = sqlite3_column_int(s.s, 0);
            json o = {{"id", id},
                      {"created", str(s.s, 1)},
                      {"total", sqlite3_column_int(s.s, 2)},
                      {"items", json::array()}};
            Stmt t(d, "SELECT product_name,category,size,price,quantity FROM order_items WHERE "
                      "order_id=?");
            t.num(1, id);
            while (sqlite3_step(t.s) == SQLITE_ROW)
                o["items"].push_back({{"name", str(t.s, 0)},
                                      {"category", str(t.s, 1)},
                                      {"size", str(t.s, 2)},
                                      {"price", sqlite3_column_int(t.s, 3)},
                                      {"quantity", sqlite3_column_int(t.s, 4)}});
            out.push_back(o);
        }
        return out;
    }
    if (path == "/api/orders" && method == "POST") {
        auto j = body(r);
        if (!j.contains("items") || !j["items"].is_array() || j["items"].empty() ||
            j["items"].size() > 100)
            throw std::runtime_error("Корзина пуста");
        d.exec("BEGIN IMMEDIATE");
        try {
            Stmt order(d, "INSERT INTO orders(total) VALUES(0)");
            order.run();
            int oid = (int)sqlite3_last_insert_rowid(d.db), total = 0;
            Stmt owner(d, "INSERT INTO order_owners(order_id,login) VALUES(?,?)");
            owner.num(1, oid);
            owner.text(2, user.login);
            owner.run();
            for (auto &x : j["items"]) {
                int id = integer(x, "id", 1, 2000000000), qty = integer(x, "quantity", 1, 1000);
                Stmt p(d, "SELECT name,category,size,price,stock FROM products WHERE id=?");
                p.num(1, id);
                if (sqlite3_step(p.s) != SQLITE_ROW || sqlite3_column_int(p.s, 4) < qty)
                    throw std::runtime_error("Недостаточно товара на складе");
                int price = sqlite3_column_int(p.s, 3);
                if ((long long)total + (long long)price * qty > 2000000000)
                    throw std::runtime_error("Сумма заказа слишком большая");
                total += price * qty;
                Stmt item(
                    d,
                    "INSERT INTO order_items(order_id,product_name,category,size,price,quantity) "
                    "VALUES(?,?,?,?,?,?)");
                item.num(1, oid);
                item.text(2, str(p.s, 0));
                item.text(3, str(p.s, 1));
                item.text(4, str(p.s, 2));
                item.num(5, price);
                item.num(6, qty);
                item.run();
                Stmt update(d, "UPDATE products SET stock=stock-? WHERE id=?");
                update.num(1, qty);
                update.num(2, id);
                update.run();
            }
            Stmt update(d, "UPDATE orders SET total=? WHERE id=?");
            update.num(1, total);
            update.num(2, oid);
            update.run();
            d.exec("COMMIT");
            return {{"ok", true}, {"id", oid}};
        } catch (...) {
            d.exec("ROLLBACK");
            throw;
        }
    }
    r->status = HTTP_NOT_FOUND;
    return {{"error", "Маршрут не найден"}};
}
int handler(request_rec *r) {
    if (!r->handler || std::string(r->handler) != "store-handler")
        return DECLINED;
    ap_set_content_type(r, "application/json; charset=utf-8");
    apr_table_set(r->headers_out, "Cache-Control", "no-store");
    try {
        const char *path = apr_table_get(r->subprocess_env, "STORE_DB_PATH");
        if (!path || !*path)
            throw std::runtime_error("STORE_DB_PATH не задан");
        DB d(path);
        schema(d);
        auto result = handle(d, r, path).dump();
        ap_rwrite(result.data(), (int)result.size(), r);
    } catch (const AccessError &e) {
        r->status = e.code;
        if (e.code == 401)
            apr_table_set(r->headers_out, "WWW-Authenticate", "Bearer");
        auto result = json({{"error", e.message}}).dump();
        ap_rwrite(result.data(), (int)result.size(), r);
    } catch (const json::exception &) {
        r->status = HTTP_BAD_REQUEST;
        ap_rputs("{\"error\":\"Некорректный JSON\"}", r);
    } catch (const std::exception &e) {
        r->status = HTTP_BAD_REQUEST;
        auto result = json({{"error", e.what()}}).dump();
        ap_rwrite(result.data(), (int)result.size(), r);
    }
    return OK;
}
void hooks(apr_pool_t *) { ap_hook_handler(handler, nullptr, nullptr, APR_HOOK_MIDDLE); }
} // namespace
extern "C" {
module AP_MODULE_DECLARE_DATA store_module = {STANDARD20_MODULE_STUFF,
                                              nullptr,
                                              nullptr,
                                              nullptr,
                                              nullptr,
                                              nullptr,
                                              hooks};
}

