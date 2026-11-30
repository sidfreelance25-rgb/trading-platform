FROM golang:1.26.11-alpine AS build
WORKDIR /app
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 go build -o /out/api ./cmd/server && \
    CGO_ENABLED=0 go build -o /out/migrate ./cmd/migrate

FROM alpine:3.23
COPY --from=build /out/ /usr/local/bin/
USER 65534:65534
CMD ["/usr/local/bin/api"]
