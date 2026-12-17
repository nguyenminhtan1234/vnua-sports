FROM nginx:1.27-alpine

RUN rm -rf /usr/share/nginx/html/*

COPY frontend/ /usr/share/nginx/html/
COPY deploy/nginx/staging.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
