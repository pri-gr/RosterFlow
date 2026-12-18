-- Runs ONCE, only when the MySQL data volume is first created. Creates the dedicated database used by the automated tests.
-- (If your volume already exists, run these two statements manually; they are non-destructive.)
CREATE DATABASE IF NOT EXISTS rosterflow_test CHARACTER SET utf8mb4;
GRANT ALL PRIVILEGES ON rosterflow_test.* TO 'rosterflow_user'@'%';
FLUSH PRIVILEGES;
