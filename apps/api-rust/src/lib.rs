//! Contacts-list library and explicitly configured private Unix transport.
//! Importing this crate does not start a listener, read configuration or connect to a database.
//! Node retains authentication, password-change and role guards. ContactActor construction
//! is not authentication; service wire conversion requires OS peer admission first.

pub mod access;
pub mod contacts;
pub mod query;
pub mod repository;
#[cfg(unix)]
pub mod service;

#[cfg(test)]
mod tests;
