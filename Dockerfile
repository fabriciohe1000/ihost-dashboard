FROM node:20-alpine
WORKDIR /app
COPY server.js ./
COPY public ./public
ENV PORT=8099 DATA_DIR=/data
EXPOSE 8099
CMD ["node", "server.js"]
