#include <httpd.h>
#include <http_config.h>
#include <http_protocol.h>
#include <http_request.h>
#include <apr_strings.h>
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
json handle(DB &d, request_rec *r) {
    std::string path = r->uri, method = r->method;
    if (path == "/api/products" && method == "GET") {
        json out = json::array();
        Stmt s(d, "SELECT id,name,category,size,price,stock,color FROM products ORDER BY id DESC");
        while (sqlite3_step(s.s) == SQLITE_ROW)
            out.push_back(product(s.s));
        return out;
    }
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
        auto result = handle(d, r).dump();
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
