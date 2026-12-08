# Le client docker (avec compose) + Node pour le petit serveur du webhook.
FROM docker:cli
RUN apk add --no-cache nodejs
COPY hook.mjs /hook.mjs
WORKDIR /deploy
# L'image docker:cli préfixe CMD par « docker » : on remplace donc ENTRYPOINT.
ENTRYPOINT ["node", "/hook.mjs"]
