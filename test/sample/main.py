from shop.cart import cart_total, is_empty

items = [{"name": "pen", "price": 10, "qty": 3}]

print("hello world")
if not is_empty(items):
    print("Bill:", cart_total(items))
