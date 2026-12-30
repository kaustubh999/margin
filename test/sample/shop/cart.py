from shop.tax import add_tax


def cart_total(items):
    total = 0
    for item in items:
        total += item["price"] * item["qty"]
    return add_tax(total)


def is_empty(items):
    return len(items) == 0
