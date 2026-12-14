FROM node:20-alpine
WORKDIR /app
COPY server.js ./
COPY public ./public
ENV PORT=8321 DATA_DIR=/data
EXPOSE 8321
CMD ["node", "server.js"]
