-- ============================================================================
-- MERTA DEAL: shelves under the four lines (owner, 24 Dec 2026).
--
-- 0056 removed the old shelves because they held one to three products each. The catalogue has 227
-- products now and the owner asked for the Categories screen to read like the big grocery apps: each
-- line as a heading with its sub-categories as picture tiles. This creates 21 shelves and files every
-- product that is not deleted under one of them. Only shelves that have products are created (the
-- owner: no "Coming soon" tiles); Vegetables & Fruits, Chicken, Meat & Fish, Kitchenware, Paan
-- Corner, Ice Creams, Beauty & Cosmetics, Health & Pharma and Sexual Wellness are added from
-- Admin -> Categories when their products are.
--
-- What changes for a product: the category it is filed under, nothing else (listing, price, stock,
-- photos, slug and orders are untouched). Tea, coffee, malt drinks, noodles, sauces, jams and spreads
-- move from Grocery & Kitchen to shelves of Fast Food & Snacks, as in the screen the owner approved.
-- Nothing is deleted. Checked before writing: no coupon points at a category, the one promotion that
-- does (the grocery collection) is a link to the line, and search_products, the home feed, the
-- admin filters, pricing and reports all read a line as itself plus its shelves.
--
-- The filing is by product name, tried in the order below (narrow shelves first), and only for a
-- product still filed directly on one of the lines named for that rule, so running this again moves
-- nothing. A product no rule matches stays on its line; the migration says how many, and refuses to
-- leave a shelf slug that next.config.mjs redirects (RETIRED_CATEGORIES) or the reserved slug
-- 'pizza' (which would switch the pizza service page to a category menu).
-- On a fresh local database the products arrive with the seed, after this file: the shelves are
-- created empty, which the shop draws as nothing.
-- ============================================================================

insert into public.categories (parent_id, name, slug, sort_order, is_active)
select p.id, s.name, s.slug, s.sort_order, true
from (values
  ('grocery', 'atta-rice-dal',          'Atta, Rice & Dal',          10),
  ('grocery', 'oil-ghee-masala',        'Oil, Ghee & Masala',        20),
  ('grocery', 'dairy-bread-eggs',       'Dairy, Bread & Eggs',       30),
  ('grocery', 'bakery-biscuits',        'Bakery & Biscuits',         40),
  ('grocery', 'dry-fruits-cereals',     'Dry Fruits & Cereals',      50),
  ('snacks', 'chips-namkeen',           'Chips & Namkeen',           10),
  ('snacks', 'sweets-chocolates',       'Sweets & Chocolates',       20),
  ('snacks', 'drinks-juices',           'Drinks & Juices',           30),
  ('snacks', 'tea-coffee-milk-drinks',  'Tea, Coffee & Milk Drinks', 40),
  ('snacks', 'instant-food',            'Instant Food',              50),
  ('snacks', 'sauces-spreads',          'Sauces & Spreads',          60),
  ('snacks', 'pizza-burgers',           'Pizza & Burgers',           70),
  ('sweets', 'cakes',                   'Cakes',                     10),
  ('sweets', 'dry-fruit-sweets',        'Dry Fruit Sweets',          20),
  ('sweets', 'traditional-sweets',      'Traditional Sweets',        30),
  ('personal-care', 'bath-body',        'Bath & Body',               10),
  ('personal-care', 'hair-care',        'Hair',                      20),
  ('personal-care', 'skin-face',        'Skin & Face',               30),
  ('personal-care', 'feminine-hygiene', 'Feminine Hygiene',          40),
  ('personal-care', 'baby-care',        'Baby Care',                 50),
  ('personal-care', 'laundry-cleaning', 'Laundry & Cleaning',        60)
) as s(line, slug, name, sort_order)
join public.categories p on p.slug = s.line and p.parent_id is null
where not exists (select 1 from public.categories c where c.slug = s.slug);

with rules as (select * from
  (values
    -- tried in this order: the narrow shelves first, so "Moong Dal namkeen" is a namkeen and hair oil is not cooking oil
    ( 1, 'pizza-burgers',          array['snacks'],            'pizza|burger'),
    ( 2, 'chips-namkeen',          array['snacks','grocery'],  'chips|namkeen|bhujia|\ysev\y|gathiya|kurkure|papad|tikha mitha|savory'),
    ( 3, 'instant-food',           array['grocery','snacks'],  'noodles|maggi|pasta|soup'),
    ( 4, 'sauces-spreads',         array['grocery','snacks'],  'sauce|ketchup|chutney|mayonnaise|\yjam\y|spread|nutella'),
    ( 5, 'tea-coffee-milk-drinks', array['grocery','snacks'],  'coffee|\ytea\y|chaipatti|bournvita|horlicks'),
    ( 6, 'sweets-chocolates',      array['snacks'],            'chocolate|cadbury|kitkat|5 star|ferrero'),
    ( 7, 'drinks-juices',          array['snacks'],            'drink|cola|water|juice|frooti|sprite|mountain dew|coke|beverage'),
    ( 8, 'bakery-biscuits',        array['grocery','snacks'],  'rusk|biscuit|cookie|toast'),
    ( 9, 'dry-fruits-cereals',     array['grocery'],           'chocos|corn ?flakes|oats|muesli|cereal|almond|cashew|raisin'),
    (10, 'dairy-bread-eggs',       array['grocery'],           'cheese|butter|\ymilk\y|\ybread\y|\yeggs?\y|paneer|curd'),
    (11, 'oil-ghee-masala',        array['grocery'],           '\yoil\y|\yghee\y|powder|masala|\ysalt\y'),
    (12, 'atta-rice-dal',          array['grocery'],           '\yatta\y|\yrice\y|\ydal\y|\ybesan\y|\ysooji\y'),
    (13, 'laundry-cleaning',       array['personal-care'],     'detergent|washing|cleaner|dishwash'),
    (14, 'feminine-hygiene',       array['personal-care'],     'sanitary|\ypads\y'),
    (15, 'baby-care',              array['personal-care'],     'diaper|\ybaby\y|pampers|mamypoko'),
    (16, 'skin-face',              array['personal-care'],     'face ?wash|scrub|lotion|cream|moistur'),
    (17, 'hair-care',              array['personal-care'],     'shampoo|hair|coconut|ayurvedic oil|conditioner'),
    (18, 'bath-body',              array['personal-care'],     'soap|bathing|hand ?wash|toothpaste|toothbrush|dant|serum bar'),
    (19, 'cakes',                  array['sweets'],            'cake'),
    (20, 'dry-fruit-sweets',       array['sweets'],            'kaju|anjeer|dry ?fruit|badam|pista'),
    (21, 'traditional-sweets',     array['sweets'],            '.')
  ) as r(ord, shelf, from_lines, pattern)),
filed as (
  select pr.id, (
    select r.shelf from rules r
    where line.slug = any(r.from_lines) and pr.name ~* r.pattern
    order by r.ord limit 1) as shelf
  from public.products pr
  join public.categories line on line.id = pr.category_id and line.parent_id is null
  where pr.deleted_at is null
)
update public.products pr
set category_id = c.id
from filed f
join public.categories c on c.slug = f.shelf and c.parent_id is not null
where pr.id = f.id and f.shelf is not null;

do $$
declare v_left int; v_bad text;
begin
  select string_agg(slug, ', ') into v_bad from public.categories
  where slug in ('pizza', 'atta', 'flour', 'rice', 'dal', 'pulses', 'oil', 'masala-spices', 'sugar', 'salt', 'dry-fruits', 'tea', 'coffee',
                 'soft-drinks', 'juice', 'water', 'chocolates', 'mithai', 'bakery-cakes');
  if v_bad is not null then
    raise exception 'SHELF_SLUG_RESERVED: % would be hidden by a redirect or change the pizza page', v_bad;
  end if;
  if exists (select 1 from public.categories c join public.categories p on p.id = c.parent_id where p.parent_id is not null) then
    raise exception 'CATEGORY_TREE_TOO_DEEP: a shelf may not sit under another shelf';
  end if;
  select count(*) into v_left
  from public.products pr join public.categories line on line.id = pr.category_id and line.parent_id is null
  where pr.deleted_at is null and exists (select 1 from public.categories s where s.parent_id = line.id);
  raise notice '0082: % product(s) stay filed directly on a line that has shelves', v_left;
end $$;
