-- Display name + designation for each HRM login (edited on Users & Access)
ALTER TABLE users ADD COLUMN display_name TEXT;
ALTER TABLE users ADD COLUMN designation TEXT;
