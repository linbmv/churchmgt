use churchmgt_contacts::service::{BoundService, EnabledConfig};

fn main() {
    if run().is_err() {
        // Do not print a database URL, SQLx Debug error, actor or private filesystem path.
        eprintln!("contacts socket configuration or service failed");
        std::process::exit(1);
    }
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    let enabled = EnabledConfig::from_lookup(|key| match std::env::var(key) {
        Ok(value) => Some(value),
        Err(std::env::VarError::NotPresent) => None,
        Err(std::env::VarError::NotUnicode(_)) => Some("\0".into()),
    })?;
    let Some(config) = enabled else { return Ok(()); };
    // Disabled startup returns above, before logging, runtime, pool, socket or signal setup.
    tracing_subscriber::fmt().json().with_writer(std::io::stderr).try_init()
        .map_err(|_| std::io::Error::other("contacts logging initialization failed"))?;
    let runtime = tokio::runtime::Builder::new_multi_thread().enable_all().build()?;
    runtime.block_on(async move {
        let (config, repository) = config.into_service()?;
        // Register shutdown signals before binding; setup failures cannot leave a listener.
        let mut terminate = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;
        let mut interrupt = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::interrupt())?;
        let service = BoundService::bind(config, repository)?;
        service.run(async move {
            tokio::select! { _ = terminate.recv() => {}, _ = interrupt.recv() => {} }
        }).await?;
        Ok::<_, Box<dyn std::error::Error>>(())
    })
}
