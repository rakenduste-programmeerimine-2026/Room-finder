<?php
/**
 * Copy to asio-relay.config.php in the folder ABOVE the web root (never inside
 * it, never into the repository) and fill in the secret there, on the host only.
 * The same value goes into Vercel's ASIO_RELAY_SECRET. See relay/README.md.
 */
return [
    'secret' => '',
];
