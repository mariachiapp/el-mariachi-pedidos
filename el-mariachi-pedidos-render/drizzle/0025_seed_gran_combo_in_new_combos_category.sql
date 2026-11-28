INSERT INTO `menu_items` (
  `item_key`, `category`, `name`, `kind`, `variants_json`, `choices_json`,
  `meat`, `description`, `photo_blob_key`, `available`, `sort_order`, `created_at`
)
SELECT
  'gran-combo-el-mariachi',
  'Combos',
  'Gran Combo El Mariachi',
  'plain',
  '{"Combo":9900}',
  '{}',
  NULL,
  '6 tacos (asada, pastor y chorizo), 6 quesabirrias, 1 huarache gigante de chorizo con asada, 1 litro de pozole, ½ litro de consomé de birria y 1 litro de agua de horchata.',
  NULL,
  1,
  (SELECT COALESCE(MAX(`sort_order`), -1) + 1 FROM `menu_items`),
  CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE EXISTS (SELECT 1 FROM `menu_items`)
  AND NOT EXISTS (
    SELECT 1 FROM `menu_items` WHERE `item_key` = 'gran-combo-el-mariachi'
  );
