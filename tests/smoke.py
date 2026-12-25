"""Run only on a fresh, disposable store. Admin credentials never go into the repository."""
import json
import os
import secrets
import subprocess
import urllib.error
import urllib.request
from pathlib import Path

BASE = "http://127.0.0.1:8080/api/"
container = os.environ.get("FORME_TEST_CONTAINER")


def set_admin(password):
    if container:
        args = ["docker", "exec", "-i", container, "htpasswd", "-niB", "-C", "12", "admin"]
        result = subprocess.run(args, input=(password + "\n").encode(), capture_output=True, check=True)
        subprocess.run(["docker", "exec", "-i", "-u", "www-data", container, "sh", "-c",
                        "umask 077 && cat > /var/lib/forme/store.sqlite.admin"],
                       input=result.stdout, check=True)
    else:
        db = Path(os.environ["FORME_TEST_DB"])
        args = [os.environ["FORME_TEST_HTPASSWD"], "-niB", "-C", "12", "admin"]
        result = subprocess.run(args, input=(password + "\n").encode(), capture_output=True, check=True)
        Path(str(db) + ".admin").write_bytes(result.stdout)


def call(path, payload=None, token=None, status=200, method=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    data = None if payload is None else json.dumps(payload).encode()
    request = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        response = urllib.request.urlopen(request, timeout=15)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        assert response.status == status, (path, response.status, status)
        return json.load(response)


products = call("products")
p = products[0]
order = {"items": [{"id": p["id"], "quantity": 1}]}
product = dict(name="Тест", category="Другое", size="M", price=100, stock=2, color="#abcdef")
item_url = "products/" + str(p["id"])
assert call("session")["user"] is None
call("orders", status=401)
call("orders", order, status=401)
call("products", product, status=401)
call(item_url, product, status=401, method="PUT")
call("products", product, "invalid", 401)
buyer = dict(login="user_" + secrets.token_hex(4), password=secrets.token_urlsafe(20))
call("register", dict(buyer, login="ADMIN"), status=403)
call("register", dict(buyer, role="admin"), status=403)
call("register", dict(buyer, password="short"), status=400)
account = call("register", buyer)
assert account["user"]["role"] == "customer"
call("register", buyer, status=409)
call("login", dict(buyer, password="incorrect-password"), status=401)
call("logout", {}, account["token"])
call("orders", order, account["token"], 401)
customer = call("login", buyer)["token"]
assert call("session", token=customer)["user"]["login"] == buyer["login"]
call("orders", token=customer, status=403)
call("products", dict(product, role="admin"), customer, 403)
call(item_url, product, customer, 403, "PUT")
assert call("products") == products
result = call("orders", order, customer)
assert result["id"] > 0
assert call("products")[0]["stock"] == p["stock"] - 1
call("orders", {"items": order["items"] + [{"id": p["id"], "quantity": 1000}]}, customer, 400)
assert call("products")[0]["stock"] == p["stock"] - 1
admin_password = secrets.token_urlsafe(24)
set_admin(admin_password)
call("login", dict(login="admin", password="incorrect-password"), status=401)
admin = call("login", dict(login="admin", password=admin_password))["token"]
assert call("session", token=admin)["user"]["role"] == "admin"
orders = call("orders", token=admin)
assert orders[0]["id"] == result["id"] and orders[0]["total"] == p["price"]
call("products", product, admin)
new_id = call("products")[0]["id"]
call("products/" + str(new_id), dict(product, price=120), admin, method="PUT")
assert call("products")[0]["price"] == 120
call("products", dict(product, price=-1), admin, 400)
set_admin(secrets.token_urlsafe(24))
call("orders", token=admin, status=401)
call("logout", {}, customer)
call("orders", order, customer, 401)
with urllib.request.urlopen("http://127.0.0.1:8080/", timeout=10) as response:
    assert response.status == 200 and b'<div id="root">' in response.read()
print("Guest, customer, admin, logout, role checks and order transaction OK")
