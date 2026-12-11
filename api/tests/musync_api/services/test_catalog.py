from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest
import requests

from musync_api import exceptions
from musync_api.services.catalog import ITunesCatalogService, parse_catalog_query


class TestITunesCatalogService:
    def test_parse_catalog_query_edge_cases(self):
        with pytest.raises(exceptions.ValidationException):
            parse_catalog_query("   ")
        with pytest.raises(exceptions.ValidationException):
            parse_catalog_query("   #track")
        with pytest.raises(exceptions.ValidationException):
            parse_catalog_query("song #nope")

        q, types = parse_catalog_query("muse #track, artist, track, ")
        assert q == "muse"
        assert types == ("track", "artist")

    def test_search_all_entity_types(self):
        service = ITunesCatalogService()

        def _fake_get(url, params=None, timeout=10, headers=None):
            entity = (params or {}).get("entity")
            resp = MagicMock(status_code=200)
            resp.raise_for_status.return_value = None
            if entity == "song":
                resp.json.return_value = {
                    "results": [
                        {
                            "kind": "song",
                            "wrapperType": "track",
                            "trackId": 101,
                            "trackName": "Starlight",
                            "artistId": 10,
                            "artistName": "Muse",
                            "collectionId": 200,
                            "collectionName": "Black Holes",
                            "artworkUrl100": "https://is1-ssl.mzstatic.com/image/100x100bb.jpg",
                            "releaseDate": "2006-07-03T07:00:00Z",
                            "primaryGenreName": "Alternative",
                            "trackNumber": 2,
                            "trackCount": 11,
                            "trackTimeMillis": 240000,
                            "previewUrl": "https://audio-ssl.itunes.apple.com/preview.m4a",
                        },
                        {"kind": "song"},  # missing id/name skipped
                    ]
                }
            elif entity == "album":
                resp.json.return_value = {
                    "results": [
                        {
                            "collectionType": "Album",
                            "collectionId": 200,
                            "collectionName": "Black Holes",
                            "artistId": 10,
                            "artistName": "Muse",
                            "artworkUrl100": "https://is1-ssl.mzstatic.com/image/100x100bb.jpg",
                            "releaseDate": "2006-07-03T07:00:00Z",
                            "primaryGenreName": "Alternative",
                            "trackCount": 11,
                        },
                        {"collectionType": "Album"},  # skipped
                    ]
                }
            elif entity == "musicArtist":
                resp.json.return_value = {
                    "results": [
                        {
                            "wrapperType": "artist",
                            "artistId": 10,
                            "artistName": "Muse",
                            "primaryGenreName": "Alternative",
                        },
                        {"wrapperType": "artist"},  # skipped
                    ]
                }
            elif entity == "podcast":
                resp.json.return_value = {
                    "results": [
                        {
                            "kind": "podcast",
                            "collectionId": 300,
                            "collectionName": "Darknet Diaries",
                            "artistName": "Jack Rhysider",
                            "artworkUrl600": "https://is1-ssl.mzstatic.com/image/600x600bb.jpg",
                            "genres": ["Technology", "Podcasts"],
                            "feedUrl": "https://feeds.megaphone.fm/darknetdiaries",
                            "trackCount": 150,
                        },
                        {"kind": "podcast"},  # skipped
                    ]
                }
            return resp

        with patch("musync_api.services.catalog.itunes.requests.get", side_effect=_fake_get):
            items = service.search("muse", limit=5)

        types_returned = {item.type for item in items}
        assert types_returned == {"track", "album", "artist", "podcast"}
        track = next(i for i in items if i.type == "track")
        assert track.images[0].url.endswith("600x600bb.jpg")
        assert track.album is not None and track.album.name == "Black Holes"
        podcast = next(i for i in items if i.type == "podcast")
        assert podcast.genres == ["Technology"]

    def test_search_validation_and_upstream_errors(self):
        service = ITunesCatalogService()
        with pytest.raises(exceptions.ValidationException):
            service.search("muse", limit=0)
        with pytest.raises(exceptions.ValidationException):
            service.search("muse", limit=51)

        with patch(
            "musync_api.services.catalog.itunes.requests.get",
            side_effect=requests.ConnectionError("offline"),
        ):
            with pytest.raises(exceptions.CatalogException):
                service.search("muse #track", limit=5)

        bad_json = MagicMock(status_code=200)
        bad_json.raise_for_status.return_value = None
        bad_json.json.side_effect = ValueError("bad json")
        with patch("musync_api.services.catalog.itunes.requests.get", return_value=bad_json):
            with pytest.raises(exceptions.CatalogException):
                service.search("muse #track", limit=5)

        non_dict = MagicMock(status_code=200)
        non_dict.raise_for_status.return_value = None
        non_dict.json.return_value = ["unexpected"]
        with patch("musync_api.services.catalog.itunes.requests.get", return_value=non_dict):
            with pytest.raises(exceptions.CatalogException):
                service.search("muse #track", limit=5)

    def test_lookup_track_album_artist_and_podcast_episodes(self):
        service = ITunesCatalogService()

        # Non-digit IDs raise CatalogNotFoundError immediately
        with pytest.raises(exceptions.CatalogNotFoundError):
            service.get_track("abc")
        with pytest.raises(exceptions.CatalogNotFoundError):
            service.get_album_tracks("abc")
        with pytest.raises(exceptions.CatalogNotFoundError):
            service.get_artist_tracks("abc")
        with pytest.raises(exceptions.CatalogNotFoundError):
            service.get_podcast_episodes("abc")

        empty_resp = MagicMock(status_code=200)
        empty_resp.raise_for_status.return_value = None
        empty_resp.json.return_value = {"results": []}
        with patch("musync_api.services.catalog.itunes.requests.get", return_value=empty_resp):
            with pytest.raises(exceptions.CatalogNotFoundError):
                service.get_track("101")
            with pytest.raises(exceptions.CatalogNotFoundError):
                service.get_album_tracks("200")
            with pytest.raises(exceptions.CatalogNotFoundError):
                service.get_artist_tracks("10")
            with pytest.raises(exceptions.CatalogNotFoundError):
                service.get_podcast_episodes("300")

        # Valid lookups
        track_resp = MagicMock(status_code=200)
        track_resp.raise_for_status.return_value = None
        track_resp.json.return_value = {
            "results": [
                {"wrapperType": "collection", "collectionId": 200},
                {
                    "wrapperType": "track",
                    "trackId": 101,
                    "trackName": "Starlight",
                    "artistName": "Muse",
                },
            ]
        }
        with patch("musync_api.services.catalog.itunes.requests.get", return_value=track_resp):
            assert service.get_track("101").name == "Starlight"
            assert len(service.get_album_tracks("200")) == 1
            assert len(service.get_artist_tracks("10")) == 1

        podcast_resp = MagicMock(status_code=200)
        podcast_resp.raise_for_status.return_value = None
        podcast_resp.json.return_value = {
            "results": [
                {
                    "wrapperType": "track",
                    "kind": "podcast",
                    "collectionName": "Darknet Diaries",
                    "artworkUrl600": "https://is1-ssl.mzstatic.com/show/600x600bb.jpg",
                },
                {
                    "wrapperType": "podcastEpisode",
                    "trackId": 999,
                    "trackName": "Ep 1: The Phreaky Bunch",
                    "episodeUrl": "https://cdn.example.com/ep1.mp3",
                    "trackTimeMillis": 1800000,
                    "releaseDate": "2024-01-15T00:00:00Z",
                    "shortDescription": "Intro episode",
                },
                {"wrapperType": "podcastEpisode", "trackName": "No URL"},  # skipped
            ]
        }
        with patch("musync_api.services.catalog.itunes.requests.get", return_value=podcast_resp):
            episodes = service.get_podcast_episodes("300")
            assert len(episodes) == 1
            assert episodes[0].artist == "Darknet Diaries"
            assert episodes[0].extractor == "podcast_rss"
            assert episodes[0].thumbnail == "https://is1-ssl.mzstatic.com/show/600x600bb.jpg"
