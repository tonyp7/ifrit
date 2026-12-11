# Reverse Proxy

The application container serves plain HTTP on port 8080, published on host port 8081 in the example compose files. 
For a real deployment, put a reverse proxy or load balancer that terminates TLS in front of it (nginx, Caddy, Traefik, a cloud load balancer), and update the environment variables in `.env` accordingly:

```text
CORS_ORIGINS=["https://ifrit.mydomain.com"]
COOKIE_SECURE=true
```

- `CORS_ORIGINS` must list the exact origin users type in the browser, scheme included.
- `COOKIE_SECURE=true` makes the session cookies HTTPS-only. Leaving it `false` behind a TLS proxy
  would send session cookies without the `Secure` flag.

Your proxy must allow request bodies of at least 11 MB through, or uploads fail before they reach
the application (see [Uploads](configuration.md#uploads)).

Your proxy must also wait at least **90 seconds** for an answer. Issuing an invoice can take more
than a minute in the worst case (it waits for another invoice being issued, then makes its PDF),
and nginx, like many load balancers, gives up after 60 seconds by default. The user would then see
an error while the invoice is still issued a few seconds later. In nginx this is
`proxy_read_timeout 90s;`, as in the configuration below; for another proxy, check its timeout for
waiting on the backend's response.


## Nginx

### Simple NGINX configuration, with Let's Encrypt

This is a simple nginx configuration, with automated redirection from HTTP to HTTPS and a built-in certbot root for validating the let's encrypt challenge.

```conf
server {
    listen 80;
    listen [::]:80;
    server_name ifrit.mydomain.com

    # Let's Encrypt HTTP-01 challenge (certbot --webroot -w /var/www/certbot)
    location ^~ /.well-known/acme-challenge/ {
        root /var/www/certbot;
        default_type text/plain;
    }

    location / {
        return 301 https://$host$request_uri;
    }
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name ifrit.mydomain.com;

    ssl_certificate     /etc/letsencrypt/live/ifrit.mydomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/ifrit.mydomain.com/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_session_cache   shared:SSL_ifrit:10m;
    ssl_session_timeout 1d;

    add_header Strict-Transport-Security "max-age=31536000" always;

    client_max_body_size 20m;

    # ifrit
    location / {
        proxy_pass http://127.0.0.1:8081;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 90s;
    }
}
```

!!! note
    Before the certificates are issued, the files `fullchain.pem` and `privkey.pem` would not exist and the configuration would fail. On a first launch, the TLS certificates should be self-signed, and immediately swapped out for the proper certs once obtained.

!!! warning
    The nginx in front of Ifrit is the one that speaks HTTP/2 to your visitors, because of the `http2 on;` line above. The Ifrit container itself only listens on plain HTTP. Keep that nginx's package up to date with your operating system's security updates, and remove `http2 on;` until you have applied an update that fixes a reported HTTP/2 flaw.


## Check the visitor's address

Ifrit needs [`FORWARDED_ALLOW_IPS`](configuration.md#forwarded_allow_ips) to include the address your
reverse proxy connects from. The proxy must also send `X-Forwarded-For`, as the configuration above
does. To check, load the sign-in page from your own computer and look at the application's log:

```shell
docker compose logs app
```

The lines starting with `INFO:` should show **your** address:

```text
INFO:     203.0.113.10:0 - "GET /api/information-banner HTTP/1.1" 200 OK
```

If they show an address such as `172.19.0.1` instead, the setting does not cover your proxy, or the
`app` service of your compose file does not pass the variable (setting it only in `.env` is not
enough). The other lines of that log, which start with an address and a date, come from the web server
inside the container and always show the proxy: that is expected.

With a second proxy in front of the first, such as a CDN, its addresses have to be listed too.

## Traefik

Untested



